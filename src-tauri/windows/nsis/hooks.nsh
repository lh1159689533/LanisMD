; LanisMD NSIS 安装钩子
;
; Tauri 会把本文件以绝对路径 !include 到渲染后的 installer.nsi 中。
; 渲染后的模板位于 target 目录，无法用相对路径引用本目录下的资源，
; 因此在这里记录本文件所在目录，供模板与 lanis-ui.nsh 引用。
;
; @changelog
; | 版本   | 变更说明                         | 关联                                         |
; | v1.0.0 | 初始实现：导出自定义资源目录       | REQ: 20261204-Windows安装包自定义 TECH: 方案C |
; /@changelog
;
; @author hhhuilli

!define LANISMD_NSIS_DIR "${__FILEDIR__}"

; 如需在安装/卸载前后执行额外逻辑（如注册右键菜单），在此定义以下宏即可：
; NSIS_HOOK_PREINSTALL / NSIS_HOOK_POSTINSTALL / NSIS_HOOK_PREUNINSTALL / NSIS_HOOK_POSTUNINSTALL
