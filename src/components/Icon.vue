<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, default: 'music' },
  size: { type: [Number, String], default: 20 },
})

// 统一 24×24 视框；play/pause 之类用 fill，其余用 stroke。
const ICONS = {
  discover:
    '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.2 5.2-5.2 2.2 2.2-5.2z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  library:
    '<rect x="3" y="4" width="4.5" height="16" rx="1.2"/><rect x="10" y="4" width="4.5" height="16" rx="1.2"/><path d="M18.5 5v14"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="7" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.4" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6 5v14"/><path d="M19 5.5v13L9 12z" fill="currentColor" stroke="none"/>',
  next: '<path d="M18 5v14"/><path d="M5 5.5v13L15 12z" fill="currentColor" stroke="none"/>',
  shuffle:
    '<path d="M4 7h3l10 10h3"/><path d="m17 14 3 3-3 3"/><path d="M4 17h3l2.6-2.6"/><path d="m14.4 9.4 2.6-2.4h3"/><path d="m17 4 3 3-3 3"/>',
  repeat:
    '<path d="m17 3 3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v2"/><path d="m7 21-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-2"/>',
  'repeat-one':
    '<path d="m17 3 3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v2"/><path d="m7 21-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-2"/><text x="12" y="15" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none">1</text>',
  volume:
    '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9.2a4 4 0 0 1 0 5.6"/><path d="M19 6.8a8 8 0 0 1 0 10.4"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m16.5 9.5 5 5"/><path d="m21.5 9.5-5 5"/>',
  lyrics:
    '<path d="M5 5h14v11H9l-4 3.5z"/><path d="M9 9h6"/><path d="M9 12.5h4"/>',
  close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
  music:
    '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  queue:
    '<path d="M4 7h11"/><path d="M4 12h11"/><path d="M4 17h7"/><path d="M17 13v7"/><path d="m17 13 4-1v6"/>',
  expand:
    '<path d="M4 9V4h5"/><path d="M20 15v5h-5"/><path d="M15 4h5v5"/><path d="M9 20H4v-5"/>',
}

const markup = computed(() => ICONS[props.name] || ICONS.music)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <g v-html="markup" />
  </svg>
</template>

<style scoped>
svg {
  display: block;
  flex: none;
}
</style>
