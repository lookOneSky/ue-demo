/**
 * 适配 video 使用 object-fit: cover 填满容器时的鼠标/触摸坐标映射，
 * 确保即使流分辨率与视口比例暂不一致，也不会出现黑边且点击位置准确。
 */
export function installCoverCoordinateConverter(converter) {
  if (!converter || typeof converter.setupNormalizeAndQuantize !== 'function') return false
  converter.setupNormalizeAndQuantize = function setupCoverNormalizeAndQuantize() {
    this.videoElementParent = this.videoElementProvider.getVideoParentElement()
    this.videoElement = this.videoElementProvider.getVideoElement()
    if (!this.videoElementParent || !this.videoElement) return

    const width = this.videoElementParent.clientWidth || 1
    const height = this.videoElementParent.clientHeight || 1
    const videoWidth = this.videoElement.videoWidth || width
    const videoHeight = this.videoElement.videoHeight || height
    const playerAspectRatio = height / width
    const videoAspectRatio = videoHeight / videoWidth

    if (playerAspectRatio > videoAspectRatio) {
      // 容器比视频更窄高：高度撑满，左右等比裁切
      const ratio = playerAspectRatio / videoAspectRatio
      this.ratio = ratio
      this.normalizeAndQuantizeUnsignedFunc = (x, y) => {
        const normalizedX = (x / width - 0.5) / ratio + 0.5
        const normalizedY = y / height
        if (normalizedX < 0 || normalizedX > 1 || normalizedY < 0 || normalizedY > 1) {
          return { inRange: false, x: 65535, y: 65535 }
        }
        return { inRange: true, x: 65536 * normalizedX, y: 65536 * normalizedY }
      }
      this.denormalizeAndUnquantizeUnsignedFunc = (x, y) => ({
        x: ((x / 65536 - 0.5) * ratio + 0.5) * width,
        y: (y / 65536) * height,
      })
      this.normalizeAndQuantizeSignedFunc = (x, y) => ({
        x: 32767 * ((x / (0.5 * width)) / ratio),
        y: 32767 * (y / (0.5 * height)),
      })
    } else {
      // 容器比视频更宽矮（或同比例）：宽度撑满，上下等比裁切
      const ratio = videoAspectRatio / playerAspectRatio
      this.ratio = ratio
      this.normalizeAndQuantizeUnsignedFunc = (x, y) => {
        const normalizedX = x / width
        const normalizedY = (y / height - 0.5) / ratio + 0.5
        if (normalizedX < 0 || normalizedX > 1 || normalizedY < 0 || normalizedY > 1) {
          return { inRange: false, x: 65535, y: 65535 }
        }
        return { inRange: true, x: 65536 * normalizedX, y: 65536 * normalizedY }
      }
      this.denormalizeAndUnquantizeUnsignedFunc = (x, y) => ({
        x: (x / 65536) * width,
        y: ((y / 65536 - 0.5) * ratio + 0.5) * height,
      })
      this.normalizeAndQuantizeSignedFunc = (x, y) => ({
        x: 32767 * (x / (0.5 * width)),
        y: 32767 * ((y / (0.5 * height)) / ratio),
      })
    }
  }
  converter.setupNormalizeAndQuantize()
  return true
}
