<script lang="ts">
  import '../styles/theme.css';
  import TooltipHost from '$lib/components/common/TooltipHost.svelte';
  let { children } = $props();
</script>

{@render children()}
<TooltipHost />

<style>
  :global(body) {
    margin: 0;
    padding: 0;
    overflow: hidden;
  }
</style>
