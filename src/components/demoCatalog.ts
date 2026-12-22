export interface CatalogNode {
  id: string
  name: string
  children?: CatalogNode[]
  file?: string
  owner?: string
  description?: string
}

function example(id: string, name: string, file: string, owner: string, description?: string): CatalogNode {
  return { id, name, file, owner, description }
}

function group(id: string, name: string, children: CatalogNode[]): CatalogNode {
  return { id, name, children }
}

export const demoCatalog: CatalogNode[] = [
  group('camera', '相机', [
    group('viewpoints', '信息获取与设置', [
      example('camera-universal', '相机信息', 'DemoCamera', 'Camera', '读取相机的位置与旋转信息，并回填到视角设置的坐标参数中。'),
      example('camera-view-setting', '视角设置', 'DemoCamera', 'Camera', '设置相机目标视角，支持指定位置、经纬度自动高程与 UE 内置点位飞行。'),
      example('camera-setting', '操作器切换', 'DemoCameraSetting', 'Scene · DasFreeFlightCamera', '切换通用、人物、自由操作器，并调节自由操作器的移动速度。'),
      example('camera-projection', '投影切换', 'DemoCameraProjection', 'Scene'),
      example('camera-operator-bound', '操作器边界限制', 'DemoCameraOperatorBound', 'Camera', '控制相机边界检查开关与水平圆形限制范围；禁用边界检查时圆形范围暂不生效。'),
      example('camera-operator-setting', '通用操作器控制', 'DemoCameraOperatorSetting', 'Camera', '控制通用操作器 Pawn 启用状态、鼠标滚轮缩放速度倍率与强制近距离平移模式。'),
    ]),
    group('roaming', '相机漫游', [
      example('camera-fly-to-target', '目标点屏幕偏移飞行', 'DemoCameraFlyToTarget', 'Camera'),
      example('caveCameraLook', '洞窟内相机定位', 'DemoCaveCameraLook', 'DasUtilsCalCircleLook · Camera'),
      example('cameraRoamingLayer', '相机路径漫游', 'DemoDasCameraRoamingLayer', 'DasCameraRoamingLayer'),
      example('cameraRoamingCircleLayer', '相机环绕漫游', 'DemoDasCameraRoamingCircleLayer', 'DasCameraRoamingCircleLayer'),
      example('splineWalk', '样条行走', 'DemoDasSplineWalk', 'DasSplineWalk'),
      example('watchGuideLine', '引导路线', 'DemoWatchGuideLine', 'WatchGuideLine'),
    ]),
    example('thirdPersonCamera', '人物换装', 'DemoDasThirdPersonCamera', 'ThirdPersonCamera'),
  ]),
  group('scene', '场景与环境', [
    example('sceneControl', '关卡加载', 'SceneDemo', 'Scene · Camera'),
    group('scene-settings', '场景设置', [
      example('compass', '指北针', 'DemoDasCompass', 'DasCompass'),
    ]),
    group('scene-actors', '角色与车辆', [
      example('carLayer', '车辆图层与运动', 'DemoDasCarLayer', 'DasCarLayer'),
    ]),
    group('weather-light', '时间天气', [
      example('weather', '天气、季节与降水', 'weatherDemo', 'Weather', '选择雨、雪或雷雨后，可分别调整对应的降水参数。'),
      example('atmosphere', '风场与云雾', 'DemoWeatherAtmosphere', 'Weather'),
      example('sky-light', '时间、日照与夜空', 'DemoWeatherLighting', 'Weather'),
      example('spotLightTool', '交互聚光灯', 'DemoDasToolSpotLight', 'DasToolSpotLight'),
    ]),
  ]),
  group('scene-sequence', '序列控制', [
    example('levelSequence', '关卡序列播放', 'levelSequence', 'LevelSequenceControl'),
  ]),
  group('origin-settings', '原点设置', [
    example('setOrigin', '场景原点设置', 'DemoDasSetOrigin', 'Scene'),
  ]),
  group('spatial', '空间查询', [
    example('screenToWorld', '屏幕坐标转世界坐标', 'DemoScreenToWorld', 'Scene'),
    example('screenPosInformer', '跟踪点位屏幕坐标', 'ScreenPosInformerDemo', 'ScreenPosInformer'),
    example('heightQuery', '高度查询', 'DemoDasHeight', 'Scene'),
    example('informerShape', '区域感应', 'DemoDasInformerShape', 'DasInformerShape'),
  ]),
  group('measurement', '测量', [
    example('measurementPoint', '点位测量', 'DemoDasMeasurementPoint', 'DasToolMeasurementPoint'),
    example('measurementDistance', '距离测量', 'DemoDasMeasurementDistance', 'DasToolMeasurementDistance'),
    example('measurementDistanceSurface', '表面距离测量', 'DemoDasMeasurementDistanceSurface', 'DasToolMeasurementDistanceSurface'),
    example('measurementArea', '面积测量', 'DemoDasMeasurementArea', 'DasToolMeasurementArea'),
    example('measurementAngle', '角度测量', 'DemoDasMeasurementAngle', 'DasToolMeasurementAngle'),
  ]),
  group('tool', '绘制与编辑', [
    group('draw-lines', '点线绘制', [
      example('pointsTool', '点位绘制', 'DasPointsToolDemo', 'DasPointsTool'),
      example('polylineLayer', '多段线图层', 'DemoDasPolylineLayer', 'DasPolylineLayer · DasPointEditTool', '创建多段线图层，使用点编辑工具编辑图层点位，并调整线条样式或删除图层。'),
      example('fitEarthPolylineLayer', '贴地折线图层', 'DemoDasFitEarthPolylineLayer', 'DasFitEarthPolylineLayer · DasPointEditTool', '创建贴地折线图层，使用点编辑工具编辑图层点位，并调整线宽、贴地、呼吸发光等属性或删除图层。'),
      example('splineLayer', '样条线图层', 'DemoDasSplineLayer', 'DasSpline · DasPointEditTool', '创建样条线图层，使用点编辑工具编辑样条点位，并调整样条类型、线宽或删除图层。'),
    ]),
    group('draw-surfaces', '多边形与贴花', [
      example('polygonLayer', '多边形图层', 'DemoDasPolygonLayer', 'DasPolygonLayer · DasPointEditTool', '创建多边形图层，使用点编辑工具编辑图层点位，并调整颜色、材质、纹理等属性或删除图层。'),
      example('fitEarthPolygonLayer', '贴地多边形图层', 'DemoDasFitEarthPolygonLayer', 'DasFitEarthPolygonLayer · DasPointEditTool', '创建贴地多边形图层，使用点编辑工具编辑图层点位，并调整贴地、呼吸发光等属性或删除图层。'),
      example('fitLookPolygonLayer', '立面多边形图层', 'DemoDasFitLookPolygonLayer', 'DasFitLookPolygonLayer · DasPointEditTool', '创建立面多边形图层，使用点编辑工具编辑图层点位，并调整立面贴附、厚度、后撤距离、纹理等属性或删除图层。'),
      example('decalLayer', '贴花图层', 'DemoDasDecalLayer', 'DasDecalLayer'),
    ]),
    group('select-transform', '选择与变换', [
      example('selectTool', '场景对象选择', 'DasSelectToolDemo', 'DasSelectTool'),
      example('selectFitPolygonTool', '立面多边形选择', 'DemoDasToolSelectFitPolygon', 'DasToolSelectFitPolygon'),
      example('gizmosTool', 'Gizmos 车辆变换', 'DemoDasGizmosTool', 'DasGizmosOperateTool'),
      example('gizmosAxisColors', 'Gizmos 坐标轴配色', 'DemoDasGizmosAxisColors', 'DasGizmosOperateTool'),
    ]),
  ]),
  group('layer-objects', '图层对象', [
    example('kezierTileset', '3Dtiles图层', 'DemoDasKezierTileset', 'DasModelTilesetLayer'),
    example('lightLayer', '灯光图层', 'DemoDasLightLayer', 'DasLightPointLayer · DasLightTorchLayer'),
  ]),
  group('layer', '图层与可视化', [
    group('layer-management', '图层管理与显示', [
      example('layerControl', '图层列表与批量控制', 'DemoLayerControl', 'DasGroupLayer'),
      example('innerLayer', '内部图层', 'DemoDasInnerLayer', 'DasInnerLayer'),
      example('groupInnerLayer', '内部图层组', 'DemoDasGroupInnerLayer', 'DasGroupInnerLayer'),
      example('customLayer', '自定义图层', 'DemoDasCustomLayer', 'DasCustomLayer'),
      example('showModel', '模型显示模式', 'DemoShowModel', 'ShowModel'),
    ]),
    group('billboards', '标牌与标注', [
      example('billboardLayer', '场景标牌（Widget Billboard）', 'DemoDasWidgetBillboardLayer', 'DasWidgetBillboardLayer'),
      example('uiBillboardLayer', '屏幕标牌（UI Billboard）', 'DemoDasUIBillboardLayer', 'DasUIBillboardLayer'),
    ]),
    group('compare-clip', '卷帘对比与裁剪', [
      example('rollerBlindTool', '模型卷帘对比', 'DemoDasToolRollerBlind', 'DasToolRollerBlind'),
      example('innerLayerRollerBlind', '内部图层卷帘对比', 'DemoDasInnerLayerRollerBlind', 'DasToolRollerBlind'),
      example('clipPlanes', '裁剪平面', 'DemoDasClipPlanes', 'DasClipPlanes'),
    ]),
  ]),
  group('app', '影像与应用', [
    group('capture', '场景截图', [
      example('screenshot', '3D Tiles 分块截图', 'DemoDasScreenshot', 'ScreenShotTileset'),
      example('screenshotLegacy', '场景截图（原接口）', 'DemoDasScreenshotLegacy', 'Scene'),
    ]),
    group('media-views', '视频与子视口', [
      example('videoCompositeLayer', '视频合成图层', 'DemoDasVideoComposite', 'DasVideoCompositeLayer'),
      example('loadModelSubView', '模型子视口', 'DemoDasLoadModelSubView', 'DasLoadModelSubView'),
    ]),
    example('dasWebAssembly', 'WebAssembly 消息收发', 'DemoDasWebAssembly', 'DasWebAssembly · CustomMessage', '通过 CustomMessage 收发 JSON，支持像素流和本地 UE WebAssembly 通道；也可加载遵循示例接口的独立 .wasm 模块。'),
    example('closeElectronApp', '关闭 Electron 应用', 'DemoDasElectron', 'DasElectron'),
  ]),
]
