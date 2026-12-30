<script>
  import { reportLeafViewer } from '@reportleaf/svelte';
  import definition from '../../report.pw.json';
  import orders from '../../data.json';
</script>

<div use:reportLeafViewer={{ definition, data: { orders }, fontsUrl: '/pw/fonts/', height: '760px' }}></div>
