/**
 * 版本常量
 * ---------------------------------------------------------------
 * 只负责构建期注入的版本号，不参与任何更新检查。
 * 网页、桌面外壳、安卓包都从这里读，避免为了一个常量拖着整套
 * 已下线的自动更新代码。
 */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'
export const APP_VERSION_CODE = typeof __APP_VERSION_CODE__ !== 'undefined' ? Number(__APP_VERSION_CODE__) : 0
