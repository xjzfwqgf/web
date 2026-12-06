/**
 * 随机播放的「洗牌袋」算法。
 *
 * 直接在 0..n-1 里每次随机挑一个（`while (i === last) i = random()`）有两个问题：
 *   1. 连听十几首很容易撞歌；
 *   2. 一轮下来有的歌听了好几遍、有的歌一次没轮到。
 *
 * 这里用 Fisher–Yates 把整个曲库洗成一条「本轮顺序」，听完一轮再重新洗；
 * 重新洗的那一轮会避开上一轮最后一首，保证不会跨轮连播同一首。
 */

/**
 * Fisher–Yates 洗牌，返回 0..n-1 的一个排列。
 * `random` 可注入，方便测试用固定序列。
 */
export function shuffledIndices(n, random = Math.random) {
  const order = Array.from({ length: Math.max(0, n | 0) }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const clamped = j >= 0 && j <= i ? j : i
    ;[order[i], order[clamped]] = [order[clamped], order[i]]
  }
  return order
}

/**
 * 以 `startIndex` 为「当前曲」开始一轮随机：当前曲固定在第 0 位，后面是洗好的顺序。
 * 用户手动点一首歌时用它，保证下一首继续随机，而不是从头开始。
 */
export function buildShuffleOrder(n, startIndex, random = Math.random) {
  const order = shuffledIndices(n, random)
  if (n <= 0) return order
  const start = Number.isInteger(startIndex) && startIndex >= 0 && startIndex < n ? startIndex : -1
  if (start >= 0) {
    const at = order.indexOf(start)
    if (at > 0) {
      ;[order[0], order[at]] = [order[at], order[0]]
    }
  }
  return order
}

/**
 * 一轮听完后重新洗牌：保证第一首不是 `excludeIndex`（上一轮最后一首），避免跨轮连播。
 */
export function buildNextShuffleOrder(n, excludeIndex, random = Math.random) {
  const order = shuffledIndices(n, random)
  if (n > 1 && order[0] === excludeIndex) {
    const j = 1 + Math.floor(random() * (n - 1))
    const clamped = j >= 1 && j < n ? j : 1
    ;[order[0], order[clamped]] = [order[clamped], order[0]]
  }
  return order
}
