<script setup>
import CoverArt from './CoverArt.vue'
import Icon from './Icon.vue'

defineProps({
  track: { type: Object, required: true },
  index: { type: Number, default: 0 },
  active: { type: Boolean, default: false },
  playing: { type: Boolean, default: false },
})

defineEmits(['play'])

function fmt(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
</script>

<template>
  <li class="track" :class="{ 'is-active': active, 'is-locked': !track.playable }">
    <button
      type="button"
      class="track__hit"
      :disabled="!track.playable"
      :aria-label="
        !track.playable
          ? `${track.title} — ${track.artist}（暂无音源）`
          : `${active && playing ? '正在播放' : '播放'} ${track.title} — ${track.artist}`
      "
      @click="$emit('play', track)"
    >
      <span class="track__idx" aria-hidden="true">
        <span v-if="active && playing" class="eq"><i /><i /><i /></span>
        <Icon v-else-if="active" name="play" :size="13" />
        <span v-else>{{ index }}</span>
      </span>

      <CoverArt class="track__cover" :src="track.coverUrl" :alt="track.album || track.title" radius="sm" :icon-size="16" />

      <span class="track__main">
        <span class="track__title">{{ track.title }}</span>
        <span class="track__artist">{{ track.artist }}</span>
      </span>

      <span class="track__dur">{{ fmt(track.duration) }}</span>

      <span class="track__go" aria-hidden="true">
        <Icon :name="active && playing ? 'pause' : 'play'" :size="15" />
      </span>
    </button>
  </li>
</template>

<style scoped>
.track {
  content-visibility: auto;
  contain-intrinsic-size: auto 64px;
}

.track__hit {
  display: grid;
  grid-template-columns: 24px 40px minmax(0, 1fr) 48px 24px;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 64px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  text-align: left;
  color: var(--text-primary);
  transition: background var(--dur-fast) var(--ease);
}

.track__hit:hover:not(:disabled),
.track__hit:focus-visible {
  background: var(--bg-hover);
}

.track__hit:disabled {
  opacity: 0.42;
}

.track__idx {
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  text-align: center;
}

.track__cover {
  width: 40px;
  border-radius: var(--radius-sm);
}

.track__main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.track__title {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track__artist {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track__dur {
  font-size: 12px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.track__go {
  display: grid;
  place-items: center;
  color: var(--text-secondary);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease);
}

.track__hit:hover .track__go,
.track__hit:focus-visible .track__go {
  opacity: 1;
}

.track.is-active .track__title {
  color: var(--accent);
}

.track.is-active .track__idx,
.track.is-active .track__go {
  color: var(--accent);
  opacity: 1;
}

/* 正在播放的三根跳动条 */
.eq {
  display: inline-flex;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
  height: 12px;
}

.eq i {
  width: 2px;
  height: 100%;
  border-radius: 1px;
  background: var(--accent);
  transform-origin: bottom;
  animation: eq 0.9s var(--ease) infinite alternate;
}

.eq i:nth-child(2) {
  height: 62%;
  animation-delay: 0.18s;
}

.eq i:nth-child(3) {
  height: 80%;
  animation-delay: 0.36s;
}

@keyframes eq {
  from {
    transform: scaleY(0.35);
  }
  to {
    transform: scaleY(1);
  }
}

@media (max-width: 860px) {
  .track__hit {
    grid-template-columns: 20px 40px minmax(0, 1fr) 44px;
    gap: 10px;
    height: 60px;
    padding: 0 8px;
  }

  .track__go {
    display: none;
  }

  .track__dur {
    font-size: 11px;
  }
}
</style>
