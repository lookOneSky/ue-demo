// URL 标牌通过查询参数调整底色，文字和图标始终保持清晰。
const opacity = new URLSearchParams(location.search).get('opacity')
if (opacity !== null && Number.isFinite(Number(opacity))) {
  document.getElementById('backdrop').setAttribute('opacity', Math.min(100, Math.max(0, Number(opacity))) / 100)
}
