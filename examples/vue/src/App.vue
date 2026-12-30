<script setup>
import { ReportLeafViewer } from '@reportleaf/vue';
import definition from '../../report.pw.json';
import orders from '../../data.json';
const options = { definition, data: { orders }, fontsUrl: '/pw/fonts/', height: '760px' };
</script>

<template>
  <ReportLeafViewer :options="options" @error="(e) => console.error(e)" />
</template>
