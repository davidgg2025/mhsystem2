import { IncidentsView } from './Incidents.js';

// 模块专属告警页：复用告警处置能力，仅锁定来源，实现拨测 / 监测告警各自独立闭环
export const DialAlertsView = {
  name: 'DialAlertsView',
  components: { IncidentsView },
  props: { query: { type: Object, default: () => ({}) } },
  template: '<IncidentsView :query="query" locked-source="dial" />',
};

export const MonitorAlertsView = {
  name: 'MonitorAlertsView',
  components: { IncidentsView },
  props: { query: { type: Object, default: () => ({}) } },
  template: '<IncidentsView :query="query" locked-source="monitor" />',
};
