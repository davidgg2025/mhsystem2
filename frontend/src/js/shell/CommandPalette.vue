<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';

const props = withDefaults(defineProps<{
  items?: any[];
  // 按记录检索：输入 ≥2 个字符时回调，返回可跳转的历史记录条目
  searchRecords?: ((kw: string) => Promise<any>) | null;
}>(), {
  items: () => [],
  searchRecords: null,
});

const emit = defineEmits<{ (e: 'run', item: any): void; (e: 'close'): void }>();

const query = ref('');
const activeIndex = ref(0);
const inputEl = ref<HTMLInputElement | null>(null);
const panelEl = ref<HTMLElement | null>(null);
const records = ref<any[]>([]);
const searching = ref(false);
let previousFocus: HTMLElement | null = null;
let searchTimer: ReturnType<typeof setTimeout> | null = null;
let searchSeq = 0;

const staticFiltered = computed(() => {
  const q = query.value.trim().toLowerCase();
  const list = props.items.filter((it) => !it.hidden);
  if (!q) return list;
  // 最近访问只服务于「空查询直接回车」：一旦输入关键字就退场，避免和检索结果重复
  return list.filter((it) => {
    if (it.recentOnly) return false;
    const hay = `${it.label} ${it.group || ''} ${it.keywords || ''}`.toLowerCase();
    return hay.includes(q);
  });
});

// 记录检索结果排在静态操作之前：输入编号/名称时回车即可直达
const filtered = computed(() => (records.value.length ? records.value.concat(staticFiltered.value) : staticFiltered.value));

const grouped = computed(() => {
  const groups: Array<{ title: string; items: any[] }> = [];
  const map = new Map<string, any[]>();
  filtered.value.forEach((it, idx) => {
    const g = it.group || '操作';
    if (!map.has(g)) {
      const arr: any[] = [];
      map.set(g, arr);
      groups.push({ title: g, items: arr });
    }
    map.get(g)!.push({ ...it, _idx: idx });
  });
  return groups;
});

watch(query, (val) => {
  activeIndex.value = 0;
  const kw = String(val || '').trim();
  if (searchTimer) clearTimeout(searchTimer);
  searchSeq += 1;
  if (!props.searchRecords || kw.length < 2) {
    records.value = [];
    searching.value = false;
    return;
  }
  const seq = searchSeq;
  searching.value = true;
  // 240ms 防抖：连续输入时不打爆后端；seq 守卫丢弃过期响应
  searchTimer = setTimeout(async () => {
    try {
      const list = await props.searchRecords!(kw);
      if (seq !== searchSeq) return;
      records.value = Array.isArray(list) ? list : [];
      activeIndex.value = 0;
    } catch (e) {
      if (seq === searchSeq) records.value = [];
    } finally {
      if (seq === searchSeq) searching.value = false;
    }
  }, 240);
});

function move(delta: number) {
  const n = filtered.value.length;
  if (!n) return;
  activeIndex.value = (activeIndex.value + delta + n) % n;
  nextTick(() => {
    const el = document.querySelector('.cmdk-item.active');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  });
}

function runActive() {
  const it = filtered.value[activeIndex.value];
  if (!it) return;
  emit('run', it);
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); emit('close'); }
  else if (e.key === 'Tab') { e.preventDefault(); if (inputEl.value) inputEl.value.focus(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); runActive(); }
}

onMounted(() => {
  previousFocus = document.activeElement as HTMLElement | null;
  nextTick(() => { if (inputEl.value) inputEl.value.focus(); });
});
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
  searchSeq += 1;
  if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
});
</script>

<template>
  <div class="cmdk-mask" @mousedown.self="emit('close')">
    <div ref="panelEl" class="cmdk" role="dialog" aria-modal="true" aria-label="命令面板" @keydown="onKey">
      <div class="cmdk-input-row">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input ref="inputEl" class="cmdk-input" v-model="query" placeholder="搜索页面、目标、计划或记录编号…" />
        <span class="kbd">Esc</span>
      </div>
      <div class="cmdk-list" tabindex="0" role="region" aria-label="命令搜索结果">
        <div v-if="searching" class="cmdk-group">正在检索记录…</div>
        <template v-if="grouped.length">
          <div v-for="g in grouped" :key="g.title">
            <div class="cmdk-group">{{ g.title }}</div>
            <div v-for="it in g.items" :key="it.id || it.label" class="cmdk-item" :class="{ active: it._idx === activeIndex }"
                 @mouseenter="activeIndex = it._idx" @click="emit('run', it)">
              <span class="cmdk-ico" v-html="it.icon || ''"></span>
              <span class="cmdk-text">{{ it.label }}</span>
              <span v-if="it.hint" class="cmdk-hint">{{ it.hint }}</span>
            </div>
          </div>
        </template>
        <div v-else class="cmdk-empty">没有匹配的操作或记录，试试输入模型名称、任务名或记录编号</div>
      </div>
      <div class="cmdk-foot">
        <span><span class="kbd">↑</span> <span class="kbd">↓</span> 选择</span>
        <span><span class="kbd">Enter</span> 执行</span>
        <span style="margin-left:auto">Ctrl / ⌘ + K 随时呼出</span>
      </div>
    </div>
  </div>
</template>
