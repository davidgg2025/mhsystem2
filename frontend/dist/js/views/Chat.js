const { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick } = window.Vue;
import { api, LOCAL_TOKEN } from '../api.js';
import { toast } from '../store.js';
import { ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import { errorText, fmtMs, fmtNum, fmtPct, fmtTime } from '../utils.js';

function newSessionState() {
  return { id: '', target_id: '', title: '', messages: [] };
}

function wsUrl() {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}/api/ws?token=${encodeURIComponent(LOCAL_TOKEN)}`;
}

// 数值单元格：缺失值统一显示「—」并标注「未提供」，数字使用 tabular-nums
const MetricCell = {
  props: {
    value: { type: [Number, String], default: null },
    kind: { type: String, default: 'ms' },
    digits: { type: Number, default: 1 },
    why: { type: String, default: '目标未提供该指标' },
  },
  computed: {
    missing() {
      return this.value === null || this.value === undefined || this.value === '' || isNaN(Number(this.value));
    },
    text() {
      if (this.missing) return '—';
      if (this.kind === 'ms') return fmtMs(this.value);
      if (this.kind === 'pct') return fmtPct(this.value, this.digits);
      if (this.kind === 'num') return fmtNum(this.value, this.digits);
      return String(this.value);
    },
  },
  template: `<span class="nowrap" :title="missing ? why : ''">{{ text }}<span v-if="missing" class="muted" style="font-size:11px"> 未提供</span></span>`,
};

function msgOf(err) {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err.message) return err.message;
  return String(err);
}

function avgOf(list) {
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

export const ChatView = {
  components: { ConfirmDialog, EmptyState, LoadingBlock, StBadge, Kpi, PageHead, SectionHead, Callout, MetricCell },
  setup() {
    const loading = ref(true);
    const loadError = ref('');
    const sessionsLoading = ref(true);
    const sessionsError = ref('');
    const targets = ref([]);
    const sessions = ref([]);
    const images = ref([]);
    const session = reactive(newSessionState());
    const form = reactive({ target_id: '', text: '', image_id: '', max_tokens: 256, temperature: 0.7 });
    const sending = ref(false);
    const uploading = ref(false);
    const showSessions = ref(true);
    const showMetrics = ref(true);
    const pendingDelete = ref(null);
    const scroller = ref(null);
    const wsState = ref('connecting');
    const viewport = ref(typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280);
    let controller = null;
    let pollTimer = null;
    let ws = null;
    let reconnectTimer = null;
    let currentRequestId = '';
    let activeAssistant = null;
    let terminalResolve = null;
    let watchdog = null;
    let unmounted = false;

    function finishTurn(errMsg) {
      if (activeAssistant) {
        activeAssistant.streaming = false;
        if (errMsg) activeAssistant.error = errMsg;
        activeAssistant = null;
      }
      sending.value = false;
      controller = null;
      currentRequestId = '';
      if (watchdog) {
        clearTimeout(watchdog);
        watchdog = null;
      }
      if (terminalResolve) {
        const resolve = terminalResolve;
        terminalResolve = null;
        resolve();
      }
    }

    function handleChatEvent(requestId, event) {
      if (!activeAssistant || requestId !== currentRequestId) return;
      if (event.type === 'meta') {
        session.id = event.session_id;
        scrollBottom();
      } else if (event.type === 'delta') {
        activeAssistant.content += event.content;
        scrollBottom();
      } else if (event.type === 'done') {
        activeAssistant.metrics = event.metrics;
      } else if (event.type === 'error') {
        activeAssistant.error = event.message || '请求失败';
      } else if (event.type === 'complete') {
        if (event.metrics) activeAssistant.metrics = event.metrics;
        if (event.error && !activeAssistant.error) activeAssistant.error = event.error.message || '请求失败';
        finishTurn();
        loadSessionList();
      } else if (event.type === 'aborted') {
        finishTurn('已停止输出（已保留已生成内容）');
      }
    }

    function connectWs() {
      if (unmounted) return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
      wsState.value = 'connecting';
      try {
        ws = new WebSocket(wsUrl());
      } catch (e) {
        wsState.value = 'closed';
        return;
      }
      ws.onopen = () => {
        wsState.value = 'open';
        ws.send(JSON.stringify({ type: 'subscribe', channels: ['*'] }));
      };
      ws.onmessage = (event) => {
        let message = null;
        try {
          message = JSON.parse(event.data);
        } catch (e) {
          return;
        }
        if (message && message.type === 'chat_event') {
          handleChatEvent(message.request_id, message.event || {});
        }
      };
      ws.onclose = () => {
        wsState.value = 'closed';
        if (activeAssistant) finishTurn('实时通道已断开，请重试或刷新页面');
        if (!unmounted) {
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(connectWs, 2000);
        }
      };
      ws.onerror = () => {
        /* 由 onclose 统一处理重连与提示 */
      };
    }

    function reconnectWs() {
      clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.onclose = null;
          ws.close();
        } catch (e) {
          /* 忽略关闭异常 */
        }
        ws = null;
      }
      connectWs();
    }

    const wsStateLabel = computed(() => {
      if (wsState.value === 'open') return '已连接';
      if (wsState.value === 'connecting') return '连接中';
      return '已断开';
    });

    const layoutColumns = computed(() => {
      if (viewport.value >= 1500) return '250px minmax(0, 1fr) 320px';
      if (viewport.value >= 1240) return '204px minmax(0, 1fr) 264px';
      return 'minmax(0, 1fr)';
    });

    const currentTarget = computed(() => targets.value.find((t) => t.id === form.target_id) || null);
    const canSend = computed(() => !!form.target_id && (form.text.trim() || form.image_id) && !sending.value);
    const messages = computed(() => session.messages || []);

    async function load() {
      loading.value = true;
      loadError.value = '';
      sessionsLoading.value = true;
      try {
        const [t, s] = await Promise.all([api.get('/api/targets'), api.get('/api/chat/sessions?limit=50')]);
        targets.value = t.items || [];
        sessions.value = s.items || [];
        sessionsError.value = '';
        if (!form.target_id && targets.value.length) form.target_id = targets.value[0].id;
        await Promise.all([loadImages(), loadSessionList()]);
      } catch (e) {
        loadError.value = errorText(e);
      } finally {
        loading.value = false;
        sessionsLoading.value = false;
      }
    }

    async function loadImages() {
      try {
        const res = await api.get('/api/images');
        images.value = res.items || [];
      } catch (e) {
        images.value = [];
      }
    }

    async function loadSessionList() {
      try {
        const res = await api.get('/api/chat/sessions?limit=50');
        sessions.value = res.items || [];
        sessionsError.value = '';
      } catch (e) {
        sessionsError.value = errorText(e);
      } finally {
        sessionsLoading.value = false;
      }
    }

    function resetSession() {
      session.id = '';
      session.target_id = form.target_id;
      session.title = '';
      session.messages.splice(0, session.messages.length);
    }

    async function openSession(item) {
      if (sending.value) return toast('当前对话正在输出，请先停止', 'warn');
      try {
        const data = await api.get('/api/chat/sessions/' + item.id);
        session.id = data.id;
        session.target_id = data.target_id;
        session.title = data.title;
        form.target_id = data.target_id;
        session.messages.splice(0, session.messages.length, ...(data.messages || []));
        scrollBottom();
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    async function deleteSession() {
      if (!pendingDelete.value) return;
      try {
        await api.del('/api/chat/sessions/' + pendingDelete.value.id);
        toast('会话已删除');
        if (session.id === pendingDelete.value.id) resetSession();
        pendingDelete.value = null;
        await loadSessionList();
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    async function uploadImage(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      uploading.value = true;
      try {
        const fd = new FormData();
        fd.append('file', file);
        const meta = await api.postForm('/api/images', fd);
        await loadImages();
        form.image_id = meta.id;
        toast('图片已上传并选中：' + meta.filename);
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        uploading.value = false;
        event.target.value = '';
      }
    }

    function scrollBottom() {
      nextTick(() => {
        if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
      });
    }

    async function send() {
      if (!canSend.value) return;
      const text = form.text.trim();
      const imageId = form.image_id;
      const targetId = form.target_id;
      if (session.id && session.target_id && session.target_id !== targetId) {
        toast('切换目标后将开始新会话', 'warn');
        resetSession();
      }
      session.target_id = targetId;
      const imageMeta = images.value.find((x) => x.id === imageId) || null;
      session.messages.push({
        role: 'user',
        content: text,
        image_id: imageId || null,
        image_name: imageMeta ? imageMeta.filename : null,
        created_at: new Date().toISOString().slice(0, 19),
      });
      const assistant = reactive({
        role: 'assistant',
        content: '',
        metrics: null,
        error: null,
        streaming: true,
        started_at: Date.now(),
        created_at: new Date().toISOString().slice(0, 19),
      });
      session.messages.push(assistant);
      form.text = '';
      form.image_id = '';
      sending.value = true;
      scrollBottom();
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        assistant.streaming = false;
        assistant.error = '实时通道未连接，请稍后重试。';
        sending.value = false;
        toast('实时通道未连接，请稍后重试', 'error');
        return;
      }
      activeAssistant = assistant;
      currentRequestId = (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now()) + Math.random());
      controller = {
        abort: () => {
          if (ws && ws.readyState === WebSocket.OPEN && currentRequestId) {
            ws.send(JSON.stringify({ type: 'chat_cancel', request_id: currentRequestId }));
          }
        },
      };
      try {
        ws.send(
          JSON.stringify({
            type: 'chat_start',
            request_id: currentRequestId,
            payload: {
              target_id: targetId,
              session_id: session.id || null,
              message: text,
              image_id: imageId || null,
              max_tokens: Number(form.max_tokens),
              temperature: Number(form.temperature),
            },
          })
        );
        await new Promise((resolve) => {
          terminalResolve = resolve;
          // 看门狗：服务端卡住不推终态且不断连时，避免输入框被永久禁用
          if (watchdog) clearTimeout(watchdog);
          watchdog = setTimeout(() => {
            watchdog = null;
            if (!terminalResolve) return;
            if (activeAssistant) {
              activeAssistant.streaming = false;
              activeAssistant.error = '等待响应超时（180 秒未收到结束事件），已停止等待。可重试或检查目标服务。';
            }
            if (ws && ws.readyState === WebSocket.OPEN && currentRequestId) {
              try {
                ws.send(JSON.stringify({ type: 'chat_cancel', request_id: currentRequestId }));
              } catch (e) {
                /* 忽略 */
              }
            }
            finishTurn();
          }, 180000);
        });
        if (!assistant.content && !assistant.error) assistant.error = '响应为空，请检查目标服务。';
      } catch (e) {
        assistant.streaming = false;
        assistant.error = errorText(e);
        toast(errorText(e), 'error', 5000);
      } finally {
        if (watchdog) {
          clearTimeout(watchdog);
          watchdog = null;
        }
        sending.value = false;
        controller = null;
        scrollBottom();
      }
    }

    function stop() {
      if (controller) controller.abort();
    }

    async function retry() {
      if (sending.value) return;
      const idx = [...session.messages].map((m) => m.role).lastIndexOf('user');
      if (idx < 0) return;
      const lastUser = session.messages[idx];
      session.messages.splice(idx);
      form.text = lastUser.content || '';
      form.image_id = lastUser.image_id || '';
      await send();
    }

    function clearChat() {
      if (sending.value) stop();
      resetSession();
      showSessions.value = true;
      toast('已开始新会话');
    }

    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text || '');
        toast('已复制');
      } catch (e) {
        toast('复制失败，请手动选择文本', 'warn');
      }
    }

    function fmtMetrics(m) {
      if (!m) return [];
      return [
        ['TTFT', fmtMs(m.ttft_ms)],
        ['TPOT', fmtMs(m.tpot_ms)],
        ['TPS', m.tps ? fmtNum(m.tps, 2) + ' token/s' : '—'],
        ['E2E', fmtMs(m.e2e_ms)],
        ['输入 Token', m.prompt_tokens == null ? '—' : m.prompt_tokens],
        ['输出 Token', m.completion_tokens == null ? '—' : m.completion_tokens],
        ['缓存命中 Token', m.cached_tokens == null ? (m.cached_tokens_present ? '0' : '未提供') : m.cached_tokens],
        ['实际命中率', m.prompt_tokens && m.cached_tokens != null ? fmtPct((m.cached_tokens / m.prompt_tokens) * 100) : '—'],
        ['Token 来源', m.token_source === 'estimated' ? '估算' : 'usage'],
      ];
    }

    // 逐轮指标：紧凑表格 + 顶部结论指标
    const turnRows = computed(() => {
      const out = [];
      let no = 0;
      messages.value.forEach((m) => {
        if (m.role !== 'assistant') return;
        no += 1;
        const mt = m.metrics || null;
        out.push({
          no,
          time: m.created_at ? fmtTime(m.created_at) : (m.streaming ? '生成中' : '—'),
          streaming: !!m.streaming,
          hasMetrics: !!mt,
          ttft: mt ? mt.ttft_ms : null,
          tpot: mt ? mt.tpot_ms : null,
          tps: mt ? mt.tps : null,
          e2e: mt ? mt.e2e_ms : null,
          prompt: mt ? mt.prompt_tokens : null,
          completion: mt ? mt.completion_tokens : null,
          cached: mt ? mt.cached_tokens : null,
          hit: mt && mt.prompt_tokens && mt.cached_tokens != null ? (mt.cached_tokens / mt.prompt_tokens) * 100 : null,
          source: mt ? mt.token_source : '',
          error: msgOf(m.error),
        });
      });
      return out;
    });

    const turnKpis = computed(() => {
      const done = turnRows.value.filter((r) => r.hasMetrics);
      const ttfts = done.filter((r) => typeof r.ttft === 'number').map((r) => r.ttft);
      const tpsList = done.filter((r) => typeof r.tps === 'number').map((r) => r.tps);
      const hits = done.filter((r) => typeof r.hit === 'number').map((r) => r.hit);
      const ttftAvg = avgOf(ttfts);
      const tpsAvg = avgOf(tpsList);
      const hitAvg = avgOf(hits);
      return [
        {
          label: '已完成轮次',
          value: done.length,
          unit: '轮',
          sub: '当前会话共 ' + turnRows.value.length + ' 轮',
          tone: '',
          tip: '已返回逐轮指标的模型回复数量；正在生成的轮次不计入。',
        },
        {
          label: '平均 TTFT',
          value: ttftAvg === null ? null : fmtMs(ttftAvg),
          unit: '',
          sub: ttftAvg === null ? '未提供（暂无流式样本）' : '样本 ' + ttfts.length + ' 轮',
          tone: '',
          tip: '各轮首 Token 延迟的算术平均；仅统计流式且非空样本。',
        },
        {
          label: '平均 TPS',
          value: tpsAvg === null ? null : fmtNum(tpsAvg, 2),
          unit: 'token/s',
          sub: tpsAvg === null ? '未提供（输出不足 2 Token）' : '样本 ' + tpsList.length + ' 轮',
          tone: '',
          tip: '各轮输出速度的算术平均；TPS = 1000 / TPOT。',
        },
        {
          label: '平均命中率',
          value: hitAvg === null ? null : fmtNum(hitAvg, 1),
          unit: '%',
          sub: hitAvg === null ? '未提供（目标未返回缓存命中数据）' : '样本 ' + hits.length + ' 轮',
          tone: '',
          tip: '各轮 缓存命中 Token ÷ 输入 Token 的算术平均。',
        },
      ];
    });

    function onResize() {
      viewport.value = window.innerWidth || 1280;
    }

    onMounted(async () => {
      connectWs();
      window.addEventListener('resize', onResize);
      await load();
      pollTimer = setInterval(loadSessionList, 20000);
    });
    onBeforeUnmount(() => {
      unmounted = true;
      window.removeEventListener('resize', onResize);
      if (ws && ws.readyState === WebSocket.OPEN && currentRequestId) {
        try {
          ws.send(JSON.stringify({ type: 'chat_cancel', request_id: currentRequestId }));
        } catch (e) {
          /* 页面卸载时忽略 */
        }
      }
      if (terminalResolve) {
        const resolve = terminalResolve;
        terminalResolve = null;
        resolve();
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (ws) ws.close();
    });

    return {
      loading, loadError, sessionsLoading, sessionsError, targets, sessions, images, session, form, sending, uploading,
      showSessions, showMetrics, pendingDelete, wsState, wsStateLabel, layoutColumns,
      currentTarget, canSend, messages, scroller, turnRows, turnKpis,
      load, resetSession, openSession, deleteSession, uploadImage, send, stop, retry, clearChat, copyText,
      reconnectWs, fmtMetrics, msgOf, fmtMs, fmtNum, fmtPct, fmtTime, errorText,
    };
  },
  template: `
  <div class="fade-in">
    <PageHead title="模型体验" desc="文本多轮 + 单图，流式输出；逐轮展示 TTFT/TPOT/TPS 与 Token 指标。体验对话不计入拨测与压测统计。">
      <template #actions>
        <button class="btn" @click="showSessions = !showSessions">{{ showSessions ? '收起会话' : '会话历史' }}</button>
        <button class="btn" @click="showMetrics = !showMetrics">{{ showMetrics ? '收起指标' : '逐轮指标' }}</button>
        <button class="btn btn-primary" @click="clearChat">新会话</button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="loadError" tone="bad" title="模型体验数据加载失败">
      <div>{{ loadError }}</div>
      <div class="mt8">建议：确认本机服务仍在运行后重试；若目标列表为空请先到「模型目标」页登记目标。</div>
      <button class="btn btn-sm mt8" @click="load">重试</button>
    </Callout>
    <template v-else>
      <Callout v-if="wsState !== 'open'" tone="warn" title="实时通道未连接" class="mb16">
        <div>流式输出依赖 WebSocket 通道，当前状态：{{ wsStateLabel }}。连接恢复前无法发送消息。</div>
        <button class="btn btn-sm mt8" @click="reconnectWs">重新连接</button>
      </Callout>

      <div class="grid chat-layout" :style="{ gridTemplateColumns: layoutColumns }">
        <div class="card card-pad" v-if="showSessions">
          <SectionHead title="会话历史" :desc="sessions.length + ' 个会话'" />
          <div v-if="sessionsLoading && !sessions.length"><LoadingBlock :rows="3" /></div>
          <Callout v-else-if="sessionsError" tone="bad" title="会话列表加载失败">
            <div>{{ sessionsError }}</div>
            <button class="btn btn-sm mt8" @click="loadSessionList">重试</button>
          </Callout>
          <EmptyState v-else-if="!sessions.length" title="暂无会话" desc="发送第一条消息即可开始。" />
          <div v-else class="flex-col" style="gap:8px;max-height:560px;overflow-y:auto">
            <div v-for="s in sessions" :key="s.id" class="card card-pad chat-session" :class="{ 'is-active': session.id === s.id }"
              :style="{ padding: '10px', cursor: 'pointer', borderColor: session.id === s.id ? 'var(--primary)' : '', boxShadow: session.id === s.id ? '0 0 0 3px rgba(36,88,230,.12)' : '' }" @click="openSession(s)">
              <div class="flex between" style="gap:8px">
                <div style="min-width:0">
                  <div class="small" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{ s.title }}</div>
                  <div class="small muted">{{ s.target_name }} · {{ s.message_count }} 条 · {{ fmtTime(s.updated_at) }}</div>
                </div>
                <button class="btn btn-sm" @click.stop="pendingDelete = s" title="删除会话">×</button>
              </div>
            </div>
          </div>
        </div>

        <div class="card card-pad chat-main">
          <div class="flex between flex-wrap mb12" style="gap:10px">
            <div style="min-width:220px">
              <label class="small muted">目标</label>
              <select class="select" v-model="form.target_id" :disabled="sending" aria-label="选择模型目标">
                <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }}（{{ t.model }}）</option>
              </select>
            </div>
            <div class="flex flex-wrap" style="gap:10px;align-items:flex-end">
              <div class="form-row" style="margin:0"><label class="small muted">max_tokens</label><input class="input" style="width:110px" type="number" min="1" max="8192" v-model.number="form.max_tokens" :disabled="sending" aria-label="最大输出 tokens" /></div>
              <div class="form-row" style="margin:0"><label class="small muted">temperature</label><input class="input" style="width:110px" type="number" step="0.1" min="0" max="2" v-model.number="form.temperature" :disabled="sending" aria-label="采样温度" /></div>
              <div class="small muted" v-if="session.id">会话：{{ session.title || session.id.slice(0, 8) }}</div>
              <StBadge :status="wsState === 'open' ? 'ok' : (wsState === 'connecting' ? 'running' : 'offline')" :label="'通道' + wsStateLabel" />
            </div>
          </div>

          <div ref="scroller" class="chat-scroll">
            <div v-if="!messages.length" class="empty" style="margin:auto">
              <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg></div>
              <div class="empty-title">开始与模型对话</div>
              <div class="empty-desc">输入文本，或附加一张图片（jpg/png/webp/bmp）一起提问；支持流式输出与逐轮指标。</div>
              <div class="chat-quick-prompts">
                <button class="btn btn-sm" @click="form.text = '用三句话解释 KV Cache 对推理延迟的影响'">解释 KV Cache</button>
                <button class="btn btn-sm" @click="form.text = '如何判断一次压测已经达到模型的稳定吞吐？'">判断稳定吞吐</button>
                <button class="btn btn-sm" @click="form.text = '请给出一份 vLLM 上线前的健康检查清单'">生成检查清单</button>
              </div>
            </div>
            <div v-for="(m, idx) in messages" :key="idx" class="chat-row" :class="m.role">
              <div class="chat-bubble" :class="m.role">
                <div class="flex between mb8" style="gap:10px">
                  <span class="small" style="font-weight:700;color:var(--ink)">{{ m.role === 'user' ? '你' : '模型' }}</span>
                  <span class="small muted" v-if="m.created_at">{{ fmtTime(m.created_at) }}</span>
                </div>
                <div style="white-space:pre-wrap;line-height:1.68;font-size:13.5px">{{ m.content || (m.streaming ? '正在生成…' : '（空）') }}</div>
                <div v-if="m.image_name" class="small muted mt8">附带图片：{{ m.image_name }}</div>
                <div v-if="msgOf(m.error)" class="alert alert-warn mt8" style="margin-bottom:0"><span>!</span><span>{{ msgOf(m.error) }}</span></div>
                <div v-if="m.metrics" class="flex flex-wrap mt8" style="gap:6px">
                  <span v-for="pair in fmtMetrics(m.metrics)" :key="pair[0]" class="badge badge-muted">{{ pair[0] }}：{{ pair[1] }}</span>
                </div>
                <div class="flex mt8" style="gap:8px">
                  <button class="btn btn-sm" @click="copyText(m.content)">复制</button>
                  <button v-if="m.role === 'assistant' && !m.streaming" class="btn btn-sm" @click="retry">重试</button>
                </div>
              </div>
            </div>
          </div>

          <div class="chat-composer mt12">
            <div class="flex flex-wrap mb8" style="gap:10px;align-items:center">
              <label class="btn btn-sm" style="cursor:pointer">
                <input type="file" accept=".jpg,.jpeg,.png,.webp,.bmp" style="display:none" @change="uploadImage" :disabled="uploading" aria-label="上传对话图片" />
                {{ uploading ? '上传中…' : '上传图片' }}
              </label>
              <select class="select" style="max-width:260px" v-model="form.image_id" :disabled="sending" aria-label="选择附带图片">
                <option value="">不附带图片</option>
                <option v-for="img in images" :key="img.id" :value="img.id">{{ img.filename }}</option>
              </select>
              <span class="small muted" v-if="form.image_id">本次请求将附带 1 张图片</span>
            </div>
            <div class="flex" style="gap:10px;align-items:flex-end">
              <textarea class="input" rows="3" style="flex:1;resize:vertical" placeholder="输入消息，Ctrl+Enter 发送" v-model="form.text" :disabled="sending" @keydown.ctrl.enter.prevent="send" aria-label="消息输入框"></textarea>
              <div class="flex-col" style="gap:8px">
                <button class="btn btn-primary" @click="send" :disabled="!canSend"><span v-if="sending" class="spinner"></span>{{ sending ? '输出中' : '发送' }}</button>
                <button class="btn btn-danger" v-if="sending" @click="stop">停止</button>
              </div>
            </div>
            <div class="small muted mt8">提示：停止后仍会保留已生成内容；错误时输入与已选图片会保留。</div>
          </div>
        </div>

        <div class="card card-pad" v-if="showMetrics">
          <SectionHead title="逐轮指标" desc="当前会话每轮模型回复的延迟与 Token" />
          <div class="kpi-grid mb12" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            <Kpi v-for="k in turnKpis" :key="k.label" v-bind="k" />
          </div>
          <EmptyState v-if="!turnRows.length" title="暂无轮次" desc="发送一条消息后，这里会列出每一轮的指标。" />
          <template v-else>
            <div class="table-wrap">
              <table class="table dense">
                <thead>
                  <tr>
                    <th>轮次</th><th class="num">TTFT</th><th class="num">TPOT</th><th class="num">TPS</th>
                    <th class="num">E2E</th><th class="num">Token 入/出</th><th class="num">命中</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in turnRows" :key="r.no">
                    <td>
                      <div class="mono">#{{ r.no }}</div>
                      <div class="small muted mono">{{ r.time }}</div>
                    </td>
                    <td class="num"><MetricCell :value="r.ttft" why="该轮未返回 TTFT（可能非流式或未产出内容）" /></td>
                    <td class="num"><MetricCell :value="r.tpot" why="该轮未返回 TPOT（输出不足 2 Token）" /></td>
                    <td class="num"><MetricCell :value="r.tps" kind="num" :digits="2" why="该轮未返回 TPS（输出不足 2 Token）" /></td>
                    <td class="num"><MetricCell :value="r.e2e" why="该轮未返回 E2E" /></td>
                    <td class="num mono nowrap">
                      <span v-if="r.prompt == null && r.completion == null" class="muted small" title="目标未返回 usage">— 未提供</span>
                      <span v-else>{{ r.prompt == null ? '—' : r.prompt }} / {{ r.completion == null ? '—' : r.completion }}</span>
                      <span v-if="r.source === 'estimated'" class="badge badge-muted" style="margin-left:4px">估算</span>
                    </td>
                    <td class="num"><MetricCell :value="r.hit" kind="pct" why="目标未返回缓存命中数据" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="small muted mt8">「— 未提供」表示目标未返回该指标，不等于 0；Token 来源标注「估算」表示按输出文本估算而非响应 usage。</div>
          </template>
        </div>
      </div>
    </template>

    <ConfirmDialog v-if="pendingDelete" title="删除会话" :message="'确定删除会话「' + pendingDelete.title + '」？删除后不可恢复。'" confirm-text="删除" danger @confirm="deleteSession" @cancel="pendingDelete = null" />
  </div>`,
};
