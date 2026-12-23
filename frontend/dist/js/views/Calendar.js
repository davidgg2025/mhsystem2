// 时间日历：独立维护节假日/调休，查看工作时段、下次切换与未来 14 天时间标签
const { ref, reactive, computed, onMounted, onBeforeUnmount } = window.Vue;
import { api } from '../api.js';
import { toast } from '../store.js';
import { Modal, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { PageHead, SectionHead, Callout } from '../ui.js';
import { fmtDateTime, slotBadgeClass, errorText } from '../utils.js';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const DAY_TYPE_LABELS = { normal: '默认规则', holiday: '节假日', special_workday: '特殊工作日' };

function pad2(n) {
  return String(n).padStart(2, '0');
}
function fmtLocalDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

export const CalendarView = {
  components: { Modal, EmptyState, LoadingBlock, MetricHelp, PageHead, SectionHead, Callout },
  setup() {
    const loading = ref(true);
    const refreshing = ref(false);
    const calError = ref('');
    const calNow = ref(null);
    const upcoming = ref([]);
    const monthData = ref(null);
    const year = ref(0);
    const month = ref(0);
    const today = ref('');
    const clock = ref('');
    const countdown = ref(0);
    const switching = ref(false);
    const dayModal = reactive({ open: false, date: '', day_type: 'normal', slot: '', loading: false });
    let clockTimer = null;

    async function loadNow() {
      try {
        const res = await api.get('/api/calendar');
        calNow.value = res || null;
        upcoming.value = (res && res.upcoming) || [];
        calError.value = '';
        const info = (res && res.now) || {};
        countdown.value = Number(info.next_switch_in_sec) || 0;
        const day = String(info.now || '').slice(0, 10);
        if (day) today.value = day;
        if (!year.value && day) {
          year.value = Number(day.slice(0, 4));
          month.value = Number(day.slice(5, 7));
        }
      } catch (e) {
        calError.value = errorText(e);
      }
    }

    async function loadMonth() {
      if (!year.value || !month.value) return;
      try {
        const res = await api.get('/api/calendar?year=' + year.value + '&month=' + month.value);
        monthData.value = res || null;
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    async function loadCalendar() {
      await loadNow();
      await loadMonth();
    }

    async function refresh() {
      refreshing.value = true;
      try {
        await loadCalendar();
      } finally {
        refreshing.value = false;
      }
    }

    function shiftMonth(delta) {
      let y = year.value;
      let m = month.value + delta;
      if (m < 1) { m = 12; y -= 1; }
      if (m > 12) { m = 1; y += 1; }
      year.value = y;
      month.value = m;
      loadMonth();
    }

    function backToToday() {
      if (!today.value) return;
      year.value = Number(today.value.slice(0, 4));
      month.value = Number(today.value.slice(5, 7));
      loadMonth();
    }

    const cells = computed(() => {
      const data = monthData.value;
      if (!data || !data.days || !data.days.length) return [];
      const offset = Number(data.days[0].weekday) || 0;
      const out = [];
      for (let i = 0; i < offset; i++) out.push({ key: 'blank-' + i, blank: true });
      data.days.forEach((d) => {
        out.push({
          key: d.date,
          blank: false,
          date: d.date,
          day: d.day,
          weekday: d.weekday,
          is_weekend: !!d.is_weekend,
          day_type: d.day_type,
          time_slot: d.time_slot,
        });
      });
      return out;
    });

    const monthTitle = computed(() => {
      if (!year.value || !month.value) return '—';
      return year.value + ' 年 ' + month.value + ' 月';
    });

    function dayTypeShort(cell) {
      if (cell.day_type === 'holiday') return '节假日';
      if (cell.day_type === 'special_workday') return '特殊工作日';
      return cell.is_weekend ? '周末' : '';
    }

    function dayStyle(cell) {
      let background = 'var(--surface)';
      if (cell.day_type === 'holiday') background = 'var(--warning-bg)';
      else if (cell.day_type === 'special_workday') background = 'var(--accent-soft)';
      else if (cell.is_weekend) background = 'var(--surface-soft)';
      const isToday = cell.date === today.value;
      return {
        borderRadius: '10px',
        border: '1px solid ' + (isToday ? 'var(--primary)' : 'var(--border-soft)'),
        background,
        padding: '6px 7px',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        boxShadow: isToday ? 'var(--ring)' : 'none',
      };
    }

    function openDay(cell) {
      dayModal.open = true;
      dayModal.date = cell.date;
      dayModal.day_type = cell.day_type || 'normal';
      dayModal.slot = cell.time_slot || '';
    }

    async function saveDay() {
      dayModal.loading = true;
      try {
        await api.post('/api/calendar/day', { date: dayModal.date, day_type: dayModal.day_type });
        toast(dayModal.day_type === 'normal' ? '已恢复该日期的默认规则' : '已将 ' + dayModal.date + ' 设为' + DAY_TYPE_LABELS[dayModal.day_type]);
        dayModal.open = false;
        await loadCalendar();
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        dayModal.loading = false;
      }
    }

    const countdownText = computed(() => {
      const s = Math.max(0, Math.floor(countdown.value));
      return pad2(Math.floor(s / 3600)) + ':' + pad2(Math.floor((s % 3600) / 60)) + ':' + pad2(s % 60);
    });

    function tick() {
      clock.value = fmtLocalDate(new Date());
      if (countdown.value > 0) countdown.value -= 1;
      if (countdown.value <= 0 && !switching.value) {
        switching.value = true;
        loadNow().then(() => { switching.value = false; }).catch(() => { switching.value = false; });
      }
    }

    function goSettings() {
      window.location.hash = '#/settings';
    }

    onMounted(async () => {
      try {
        await loadCalendar();
      } finally {
        loading.value = false;
      }
      tick();
      clockTimer = setInterval(tick, 1000);
    });

    onBeforeUnmount(() => {
      if (clockTimer) clearInterval(clockTimer);
    });

    return {
      loading, refreshing, calError, calNow, upcoming, monthData, year, month, today, clock, countdown, switching,
      dayModal, cells, monthTitle, countdownText, WEEKDAYS, DAY_TYPE_LABELS,
      loadCalendar, refresh, shiftMonth, backToToday, dayTypeShort, dayStyle, openDay, saveDay, goSettings,
      fmtDateTime, slotBadgeClass,
    };
  },
  template: `
  <div class="fade-in calendar-page">
    <PageHead title="时间日历" desc="维护节假日与调休，查看工作时段、下次切换与未来 14 天时间标签；供拨测计划、健康监测与历史记录统一使用。">
      <template #actions>
        <button class="btn" @click="refresh" :disabled="refreshing"><span v-if="refreshing" class="spinner"></span>刷新</button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

    <div v-else class="grid cal-split mb16">
      <div class="card card-pad">
        <SectionHead title="月度日历" desc="点击日期可设置当天类型，用于时间标签与计划执行记录归类">
          <template #title>
            <span>月度日历</span>
            <MetricHelp :text="'本地时间判定优先级：节假日 → 特殊工作日（调休）→ 工作日+工作时段 → 非工作时段。点击任意日期可单独设置为节假日或特殊工作日。'" />
          </template>
          <template #actions>
            <button class="btn btn-sm" @click="shiftMonth(-1)">‹ 上一月</button>
            <button class="btn btn-sm" @click="backToToday">本月</button>
            <button class="btn btn-sm" @click="shiftMonth(1)">下一月 ›</button>
          </template>
        </SectionHead>

        <Callout v-if="calError" tone="bad" title="时间信息加载失败" class="mb12">
          <div>{{ calError }}</div>
          <div class="mt8">建议：确认本机服务仍在运行后重试。</div>
          <button class="btn btn-sm mt8" @click="loadCalendar">重试</button>
        </Callout>

        <div class="flex between flex-wrap" style="gap:12px;padding:12px 14px;border-radius:13px;background:var(--surface-soft);border:1px solid var(--border-soft)">
          <div>
            <div class="small muted">当前时间标签</div>
            <div class="flex" style="gap:9px;margin-top:3px;align-items:baseline">
              <span style="font-size:26px;font-weight:600;letter-spacing:-.5px">{{ calNow ? calNow.now.time_slot : '—' }}</span>
              <span class="badge" :class="calNow ? slotBadgeClass(calNow.now.time_slot) : 'badge-muted'">{{ calNow && calNow.now.next_switch_label ? calNow.now.next_switch_label : '时段切换' }}</span>
            </div>
          </div>
          <div style="text-align:right">
            <div class="mono small muted">{{ clock }}</div>
            <div class="small" style="margin-top:4px">
              下次切换倒计时 <span class="mono" style="font-weight:600;color:var(--primary-600)">{{ countdownText }}</span>
            </div>
          </div>
        </div>

        <div class="flex between mt16 mb8">
          <div class="card-title" style="font-size:14px">{{ monthTitle }}</div>
          <span class="small muted" v-if="monthData">工作时段 {{ monthData.work_start }}–{{ monthData.work_end }}</span>
        </div>

        <div v-if="!cells.length" class="small muted">日历加载中或当月无数据</div>
        <div v-else class="grid" style="grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">
          <div v-for="(w, wi) in WEEKDAYS" :key="'wd-' + wi" class="small muted" style="text-align:center;padding:3px 0">{{ w }}</div>
          <template v-for="cell in cells" :key="cell.key">
            <div v-if="cell.blank" class="cal-day-blank"></div>
            <div v-else class="cal-day" :style="dayStyle(cell)" @click="openDay(cell)">
              <div class="flex between" style="gap:4px">
                <span class="mono small" :style="cell.date === today ? 'font-weight:600;color:var(--primary-600)' : ''">{{ cell.day }}</span>
                <span v-if="dayTypeShort(cell)" class="badge cal-day-type"
                  :class="cell.day_type === 'holiday' ? 'badge-warning' : (cell.day_type === 'special_workday' ? 'badge-purple' : 'badge-muted')">{{ dayTypeShort(cell) }}</span>
              </div>
              <div class="cal-day-slot muted" style="font-size:10.5px;line-height:1.35">{{ cell.time_slot }}</div>
            </div>
          </template>
        </div>

        <div class="flex flex-wrap" style="gap:12px;margin-top:12px">
          <span class="small muted"><span class="badge badge-warning" style="height:16px">节假日</span> 全天不计工作时段</span>
          <span class="small muted"><span class="badge badge-purple" style="height:16px">特殊工作日</span> 按工作日规则</span>
          <span class="small muted"><span class="badge badge-muted" style="height:16px">周末</span> 默认非工作时段</span>
        </div>
      </div>

      <div class="flex-col" style="gap:16px">
        <div class="card card-pad">
          <SectionHead title="工作时段与工作日" desc="只读展示，需修改请前往设置页">
            <template #actions>
              <button class="btn btn-sm btn-ghost" @click="goSettings">去设置 →</button>
            </template>
          </SectionHead>
          <div class="kv-list" style="grid-template-columns:1fr" v-if="calNow">
            <div class="kv"><span class="kv-k">工作时段</span><span class="kv-v mono">{{ calNow.now.work_start }}–{{ calNow.now.work_end }}</span></div>
            <div class="kv">
              <span class="kv-k">工作日</span>
              <span class="kv-v">
                <template v-for="(d, di) in calNow.now.workdays" :key="'work-' + di">{{ WEEKDAYS[d] }}{{ di === calNow.now.workdays.length - 1 ? '' : '、' }}</template>
              </span>
            </div>
            <div class="kv"><span class="kv-k">节假日</span><span class="kv-v">{{ calNow.now.holidays && calNow.now.holidays.length ? calNow.now.holidays.join('、') : '未设置' }}</span></div>
            <div class="kv"><span class="kv-k">特殊工作日</span><span class="kv-v">{{ calNow.now.special_workdays && calNow.now.special_workdays.length ? calNow.now.special_workdays.join('、') : '未设置' }}</span></div>
            <div class="kv"><span class="kv-k">下次切换</span><span class="kv-v mono">{{ calNow.now.next_switch_at ? fmtDateTime(calNow.now.next_switch_at) : '—' }}</span></div>
          </div>
          <EmptyState v-else title="暂无时间配置" desc="请前往设置页配置工作时段与工作日。" />
          <Callout tone="info" class="mt12">工作时段与工作日由「设置」页统一维护，本页仅维护单日节假日与调休。</Callout>
        </div>

        <div class="card card-pad">
          <SectionHead title="未来时段" desc="未来 14 天的时间标签" />
          <EmptyState v-if="!upcoming.length" title="暂无数据" desc="时间标签由本机日历规则计算，稍后会自动刷新。" />
          <div v-else class="flex-col" tabindex="0" role="region" aria-label="未来 14 天时段" style="gap:6px;max-height:300px;overflow-y:auto">
            <div v-for="u in upcoming" :key="u.date" class="flex between" style="padding:5px 0;border-bottom:1px dashed var(--border-soft)">
              <span class="small mono">{{ u.date }} <span class="muted">{{ WEEKDAYS[u.weekday] }}</span></span>
              <span class="badge" :class="slotBadgeClass(u.time_slot)">{{ u.time_slot }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <Modal v-if="dayModal.open" title="设置日期类型" :subtitle="dayModal.date + (dayModal.slot ? ' · ' + dayModal.slot : '')" @close="dayModal.open = false">
      <div class="flex-col" style="gap:14px">
        <div class="segmented" style="width:100%">
          <button type="button" style="flex:1" :class="{ active: dayModal.day_type === 'normal' }" @click="dayModal.day_type = 'normal'">默认规则</button>
          <button type="button" style="flex:1" :class="{ active: dayModal.day_type === 'holiday' }" @click="dayModal.day_type = 'holiday'">节假日</button>
          <button type="button" style="flex:1" :class="{ active: dayModal.day_type === 'special_workday' }" @click="dayModal.day_type = 'special_workday'">特殊工作日</button>
        </div>
        <Callout tone="info">节假日全天按「节假日」标签，不计入工作时段；特殊工作日（调休）按工作日规则判定；选择「默认规则」将清除该日期的自定义设置。</Callout>
      </div>
      <template #footer>
        <button class="btn" @click="dayModal.open = false" :disabled="dayModal.loading">取消</button>
        <button class="btn btn-primary" @click="saveDay" :disabled="dayModal.loading">
          <span v-if="dayModal.loading" class="spinner"></span>保存
        </button>
      </template>
    </Modal>
  </div>`,
};
