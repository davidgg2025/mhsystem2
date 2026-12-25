<script setup lang="ts">
import { IncidentsView } from './Incidents.js';

const props = defineProps<{ query?: Record<string, string> }>();
</script>

<template>
  <IncidentsView :query="props.query" locked-source="monitor" />
</template>
