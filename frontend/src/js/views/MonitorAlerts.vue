<script setup lang="ts">
import IncidentsView from './Incidents.vue';

const props = defineProps<{ query?: Record<string, string> }>();
</script>

<template>
  <IncidentsView :query="props.query" locked-source="monitor" />
</template>
