import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { NModal, NCard, NDrawer } from 'naive-ui';
import { StBadge, Kpi, PageHead, SectionHead, FilterBar, Drawer, statusTone } from '../ui.js';
import { MetricHelp, Modal } from '../components.js';
import { modalCardSize, modalWidth, normalizeModalSize } from './modal';

function mountModal(props: Record<string, unknown>, slots: Record<string, string> = {}) {
  return mount(Modal, {
    props,
    slots,
    attachTo: document.body,
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('statusTone', () => {
  it('统一状态语义映射与未知兜底', () => {
    expect(statusTone('healthy')).toEqual({ label: '健康', cls: 'st-ok' });
    expect(statusTone('abnormal')).toEqual({ label: '异常', cls: 'st-bad' });
    expect(statusTone('unhealthy')).toEqual({ label: '异常', cls: 'st-bad' });
    expect(statusTone('running')).toEqual({ label: '运行中', cls: 'st-run' });
    expect(statusTone('')).toEqual({ label: '未知', cls: 'st-unknown' });
    expect(statusTone(null)).toEqual({ label: '未知', cls: 'st-unknown' });
    expect(statusTone('自定义状态')).toEqual({ label: '自定义状态', cls: 'st-unknown' });
  });
});

describe('StBadge', () => {
  it('按状态渲染语义标签并支持自定义文案', () => {
    const w = mount(StBadge, { props: { status: 'unhealthy' } });
    expect(w.text()).toBe('异常');
    const custom = mount(StBadge, { props: { status: 'custom', label: '特殊' } });
    expect(custom.text()).toBe('特殊');
    const fallback = mount(StBadge, { props: { status: 'custom' } });
    expect(fallback.text()).toBe('custom');
  });
});

describe('Kpi', () => {
  it('渲染标签、数值、单位、说明与提示', () => {
    const w = mount(Kpi, {
      props: { label: '可用性', value: 99.5, unit: '%', sub: '近 7 天', tone: 'ok', tip: '按样本加权' },
    });
    expect(w.classes()).toContain('kpi');
    expect(w.classes()).toContain('ok');
    expect(w.find('.kpi-label').text()).toContain('可用性');
    expect(w.find('.help').attributes('data-tip')).toBe('按样本加权');
    expect(w.find('.kpi-value').text()).toBe('99.5%');
    expect(w.find('.kpi-sub').text()).toBe('近 7 天');
  });

  it('缺失值显示占位符且不展示单位', () => {
    for (const value of [null, undefined, '', '—']) {
      const w = mount(Kpi, { props: { label: '延迟', value: value as any, unit: 'ms' } });
      expect(w.find('.kpi-empty').text()).toBe('—');
      expect(w.find('.kpi-unit').exists()).toBe(false);
    }
  });
});

describe('PageHead / SectionHead / FilterBar / MetricHelp', () => {
  it('PageHead 渲染默认标题、说明与操作插槽', () => {
    const w = mount(PageHead, {
      props: { title: '拨测总览', desc: '说明文字' },
      slots: { actions: '<button class="act">新建</button>' },
    });
    expect(w.find('.page-title').text()).toBe('拨测总览');
    expect(w.find('.page-desc').text()).toBe('说明文字');
    expect(w.find('.page-actions .act').text()).toBe('新建');
  });

  it('SectionHead 透传 attrs（id）并渲染操作插槽', () => {
    const w = mount(SectionHead, {
      props: { title: '审计', desc: '记录写操作' },
      attrs: { id: 'set-audit' },
      slots: { actions: '<button>导出</button>' },
    });
    expect(w.find('.section-head').attributes('id')).toBe('set-audit');
    expect(w.find('.section-title').text()).toBe('审计');
    expect(w.find('.section-desc').text()).toBe('记录写操作');
    expect(w.text()).toContain('导出');
  });

  it('FilterBar 与 MetricHelp 保持既有结构与样式类', () => {
    const bar = mount(FilterBar, { slots: { default: '<span class="f">筛选</span>' } });
    expect(bar.classes()).toContain('filter-bar');
    expect(bar.find('.f').exists()).toBe(true);

    const help = mount(MetricHelp, { props: { text: 'TTFT 口径', left: true } });
    expect(help.classes()).toEqual(expect.arrayContaining(['help', 'left']));
    expect(help.attributes('data-tip')).toBe('TTFT 口径');
    expect(help.attributes('tabindex')).toBe('0');
    expect(help.text()).toBe('?');
  });
});

describe('Modal', () => {
  it('尺寸归一：modal-wide 映射为 wide，宽表单不回退 560px', () => {
    expect(normalizeModalSize('modal-wide')).toBe('wide');
    expect(normalizeModalSize('wide')).toBe('wide');
    expect(normalizeModalSize('')).toBe('');
    expect(modalWidth('')).toBe('560px');
    expect(modalWidth('wide')).toBe('820px');
    expect(modalWidth('modal-wide')).toBe('820px');
    expect(modalWidth('xl')).toBe('1080px');
    expect(modalCardSize('wide')).toBe('large');
    expect(modalCardSize('modal-wide')).toBe('large');
    expect(modalCardSize('xl')).toBe('large');
    expect(modalCardSize('')).toBe('medium');
  });

  it('渲染标题/副标题/主体/底部插槽并按尺寸传参', async () => {
    for (const [size, width, cardSize] of [
      ['modal-wide', '820px', 'large'],
      ['wide', '820px', 'large'],
      ['xl', '1080px', 'large'],
      ['', '560px', 'medium'],
    ] as const) {
      const w = mountModal(
        { title: '编辑目标', subtitle: '配置模型服务', size },
        { default: '<div class="modal-body-slot">表单内容</div>', footer: '<button class="ok">保存</button>' },
      );
      await nextTick();
      const modalEl = document.body.querySelector('.n-modal') as HTMLElement;
      expect(modalEl.style.width).toBe(width);
      expect(w.findComponent(NCard).props('size')).toBe(cardSize);
      expect(w.findComponent(NCard).props('contentStyle')).toEqual({ maxHeight: '68vh', overflowY: 'auto' });
      expect(document.body.querySelector('.modal-title')?.textContent).toBe('编辑目标');
      expect(document.body.querySelector('.modal-sub')?.textContent).toBe('配置模型服务');
      expect(document.body.querySelector('.n-card__footer .ok')?.textContent).toBe('保存');
      expect(document.body.textContent).toContain('表单内容');
      w.unmount();
    }
  });

  it('未提供 footer 插槽时不渲染底部区域', async () => {
    const w = mountModal({ title: '提示', size: 'wide' }, { default: '<div>内容</div>' });
    await nextTick();
    expect(document.body.querySelector('.n-card__footer')).toBeNull();
    expect(document.body.querySelector('.modal-sub')).toBeNull();
    w.unmount();
  });

  it('卡片关闭与遮罩/Esc 更新均触发 close 事件', async () => {
    const a = mountModal({ title: 'A' });
    await nextTick();
    a.findComponent(NCard).vm.$emit('close');
    expect(a.emitted('close')).toHaveLength(1);
    a.unmount();
    document.body.innerHTML = '';

    const b = mountModal({ title: 'B' });
    await nextTick();
    b.findComponent(NModal).vm.$emit('update:show', false);
    expect(b.emitted('close')).toHaveLength(1);
    b.unmount();
    document.body.innerHTML = '';

    // show 仍为 true 的更新不应关闭
    const c = mountModal({ title: 'C' });
    await nextTick();
    c.findComponent(NModal).vm.$emit('update:show', true);
    expect(c.emitted('close')).toBeUndefined();
    c.unmount();
  });

  it('closeOnMask 透传到 NModal', async () => {
    const w = mountModal({ title: 'D', closeOnMask: false });
    await nextTick();
    expect(w.findComponent(NModal).props('maskClosable')).toBe(false);
    expect(w.findComponent(NModal).props('closeOnEsc')).toBe(true);
    expect(w.findComponent(NModal).props('autoFocus')).toBe(true);
    expect(w.findComponent(NModal).props('transformOrigin')).toBe('center');
    w.unmount();
    document.body.innerHTML = '';

    const w2 = mountModal({ title: 'E' });
    await nextTick();
    expect(w2.findComponent(NModal).props('maskClosable')).toBe(true);
    w2.unmount();
  });
});

describe('Drawer', () => {
  it('保留尺寸、标题与关闭按钮行为', async () => {
    const w = mount(Drawer, {
      props: { title: '拨测详情', subtitle: '副标题', size: 'wide' },
      slots: { default: '<div class="drawer-slot">内容</div>', footer: '<button class="foot-ok">完成</button>' },
      attachTo: document.body,
    });
    await nextTick();
    expect(w.findComponent(NDrawer).props('width')).toBe(860);
    expect(w.findComponent(NDrawer).props('maskClosable')).toBe(true);
    expect(document.body.querySelector('.drawer.wide')).toBeTruthy();
    expect(document.body.querySelector('.drawer-title')?.textContent).toBe('拨测详情');
    expect(document.body.querySelector('.drawer-sub')?.textContent).toBe('副标题');
    expect(document.body.querySelector('.drawer-body .drawer-slot')?.textContent).toBe('内容');
    expect(document.body.querySelector('.drawer-foot .foot-ok')?.textContent).toBe('完成');
    (document.body.querySelector('.drawer .modal-close') as HTMLElement).click();
    await nextTick();
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
  });
});

describe('旧导出路径兼容', () => {
  it('ui.js / components.js / components-result.js / shell.js 导出名保持不变', async () => {
    const ui = await import('../ui.js');
    const comps = await import('../components.js');
    const result = await import('../components-result.js');
    const shell = await import('../shell.js');
    ['StBadge', 'Kpi', 'PageHead', 'SectionHead', 'FilterBar', 'Callout', 'Drawer', 'GlossaryDrawer'].forEach((name) => {
      expect((ui as Record<string, unknown>)[name], `ui.${name}`).toBeTruthy();
    });
    expect(typeof ui.statusTone).toBe('function');
    expect(Array.isArray(ui.GLOSSARY)).toBe(true);
    ['MetricHelp', 'StatusBadge', 'Modal', 'ConfirmDialog', 'ToastStack', 'ChartBox', 'EmptyState', 'LoadingBlock'].forEach((name) => {
      expect((comps as Record<string, unknown>)[name], `components.${name}`).toBeTruthy();
    });
    expect(result.DialResultPanel).toBeTruthy();
    ['deriveNotifications', 'refreshNotifications', 'CommandPalette', 'NotificationCenter', 'TaskBar'].forEach((name) => {
      expect((shell as Record<string, unknown>)[name], `shell.${name}`).toBeTruthy();
    });
  });
});
