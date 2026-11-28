<script setup>
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  src: { type: String, default: '' },
  alt: { type: String, default: '' },
  /** card | sm | pill */
  radius: { type: String, default: 'card' },
  /** 首屏图不要懒加载 */
  eager: { type: Boolean, default: false },
  iconSize: { type: [Number, String], default: 22 },
})

const broken = ref(false)

watch(
  () => props.src,
  () => {
    broken.value = false
  },
)

// 没有封面时按曲名生成一个稳定的深色渐变，避免一片死黑
const hue = computed(() => {
  let h = 0
  for (const ch of props.alt || '') h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
})

const fallbackStyle = computed(() => ({
  background: `linear-gradient(135deg, hsl(${hue.value} 26% 24%), hsl(${hue.value} 30% 12%))`,
}))

const showImage = computed(() => !!props.src && !broken.value)
</script>

<template>
  <div
    class="cover"
    :class="['cover--' + radius, { 'cover--empty': !showImage }]"
    :style="!showImage ? fallbackStyle : null"
  >
    <img
      v-if="showImage"
      :src="src"
      :alt="alt"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      draggable="false"
      @error="broken = true"
    />
    <span v-else class="cover__fallback" aria-hidden="true">
      <Icon name="music" :size="iconSize" />
    </span>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background: var(--bg-elevated);
  flex: none;
}

.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
}

.cover--card {
  border-radius: var(--radius-card);
}

.cover--sm {
  border-radius: var(--radius-sm);
}

.cover--pill {
  border-radius: 50%;
}

.cover__fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: rgba(255, 255, 255, 0.55);
}
</style>
