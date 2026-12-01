// SDK 的单次监听在工作台重新挂载或更换通道时继续复用。
export const singletonKeys = new Set(['DasExcuteReturn', 'DasElectron', 'Scene', 'ScreenShotTileset',
  'DasInformerShape', 'CustomMessage', 'ScreenPosInformer', 'DasUIBillboardLayer', 'DasEmbedViewer'])
export const singletonListeners = new Map()
