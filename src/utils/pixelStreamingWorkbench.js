import { Flags, MessageDirection, OptionParameters } from '@epicgames-ps/lib-pixelstreamingfrontend-ue5.3'
import { installCoverCoordinateConverter } from './pixelStreamingCover.js'

export { installCoverCoordinateConverter }

export function syncPixelViewport(viewer) {
  viewer?.stream?._webRtcController?.setUpMouseAndFreezeFrame?.()
}

export function configurePixelStreaming(viewer) {
  const stream = viewer.stream
  for (const name of ['XREyeViews', 'XRButtonTouchReleased']) {
    if (!stream.toStreamerHandlers.has(name)) stream.registerMessageHandler(name, MessageDirection.ToStreamer)
  }

  const controller = stream._webRtcController
  if (controller?.videoPlayer?.onMatchViewportResolutionCallback) {
    const originalMatchResolution = controller.videoPlayer.onMatchViewportResolutionCallback
    controller.videoPlayer.onMatchViewportResolutionCallback = (width, height) => {
      const targetWidth = Math.round(width)
      const targetHeight = Math.round(height)
      if (targetWidth <= 0 || targetHeight <= 0) return
      originalMatchResolution(targetWidth, targetHeight)
    }
  }
  installCoverCoordinateConverter(controller?.coordinateConverter)

  // 首帧前可能没有 codecId。保留协商出的有效选项，避免 5.3 SDK 用空统计值设置编码。
  let codecSelected = false
  stream.addEventListener('webRtcConnecting', () => { codecSelected = false })
  stream.addEventListener('statsReceived', ({ data }) => {
    if (codecSelected) return
    const stats = data.aggregatedStats
    if (stats.codecs.get(stats.inboundVideoStats.codecId)) return
    const config = stream.config
    const setting = config.getSettingOption(OptionParameters.PreferredCodec)
    const codec = setting.options.includes(setting.selected) ? setting.selected : setting.options[0]
    if (codec) {
      config.setOptionSettingValue(OptionParameters.PreferredCodec, codec)
      codecSelected = true
    }
  })

  return enabled => {
    const config = stream.config
    if (config.isFlagEnabled(Flags.KeyboardInput) !== enabled) config.setFlagEnabled(Flags.KeyboardInput, enabled)
  }
}
