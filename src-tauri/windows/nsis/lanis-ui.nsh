; LanisMD 安装程序界面层
;
; 在 MUI2 外壳之上实现扁平化单窗口界面：隐藏原生向导的标题栏图片、分隔线与底部按钮，
; 将页面容器铺满客户区，再用 nsDialogs/Win32 控件绘制主页面、进度页与完成页。
; 仅依赖 NSIS 内置插件（nsDialogs、System）与 Tauri 自带的 nsis_tauri_utils，不引入第三方 DLL。
;
; 由 installer.nsi 在语言定义之后 include，可直接使用模板中的 define 与变量
; （PRODUCTNAME、VERSION、ESTIMATEDSIZE、UNINSTKEY、PassiveMode、WixMode 等）。
;
; @changelog
; | 版本   | 变更说明                                     | 关联                                         |
; | v1.0.0 | 初始实现：主页面 / 进度页 / 完成页与 DPI 适配   | REQ: 20261204-Windows安装包自定义 TECH: 方案C |
; /@changelog
;
; @author hhhuilli

!include LogicLib.nsh
!include WinMessages.nsh
!include nsDialogs.nsh
!include FileFunc.nsh

; ---------------------------------------------------------------------------
; 视觉常量（尺寸均为 96 DPI 下的像素值，运行时按实际 DPI 缩放）
; ---------------------------------------------------------------------------
!define LANIS_UI_WIDTH 600
!define LANIS_UI_HEIGHT 400
!define LANIS_LOGO_BASE 80
!define LANIS_FONT_FACE "Microsoft YaHei UI"

; SetCtlColors 使用 0xRRGGBB
!define LANIS_COLOR_BG 0xF5F5F7
!define LANIS_COLOR_TEXT 0x1F1F1F
!define LANIS_COLOR_MUTED 0x6B7280
!define LANIS_COLOR_PRIMARY 0x1F1F1F
!define LANIS_COLOR_ON_PRIMARY 0xFFFFFF
!define LANIS_COLOR_SECONDARY 0xE5E7EB
!define LANIS_COLOR_LINK 0x2563EB

; Win32 COLORREF 使用 0x00BBGGRR，供进度条消息使用
!define LANIS_COLORREF_BAR 0x001F1F1F
!define LANIS_COLORREF_TRACK 0x00EBE7E5

; 原生 MUI 外壳上需要隐藏的控件：下一步/取消/上一步、品牌文字、标题区背景/文字/图片、分隔线
!define LANIS_CHROME_IDS "1 2 3 1028 1034 1035 1036 1037 1038 1039 1045 1046 1256"

!define /ifndef SW_HIDE 0
!define /ifndef SW_SHOW 5
!define /ifndef SS_CENTER 0x00000001
!define /ifndef SS_RIGHT 0x00000002
!define /ifndef SS_BITMAP 0x0000000E
!define /ifndef SS_CENTERIMAGE 0x00000200
!define /ifndef STM_SETIMAGE 0x0172
!define /ifndef IMAGE_BITMAP 0
!define /ifndef LR_LOADFROMFILE 0x0010
!define /ifndef PBM_SETBARCOLOR 0x0409
!define /ifndef PBM_SETBKCOLOR 0x2001
!define LANIS_SWP_FLAGS 0x0014 ; SWP_NOZORDER | SWP_NOACTIVATE
!define LANIS_WM_GOTO_NEXT 0x0408 ; NSIS 内部消息 WM_NOTIFY_OUTER_NEXT

; ---------------------------------------------------------------------------
; 状态变量
; ---------------------------------------------------------------------------
Var LanisDpi
Var LanisClientW
Var LanisClientH
Var LanisLogoSize
Var LanisLogoBitmap
Var LanisFontTitle
Var LanisFontSubtitle
Var LanisFontBody
Var LanisFontButton
; 布局临时变量，避免与调用方的 $0-$9 冲突
Var LanisX
Var LanisY
Var LanisW
Var LanisH
; 主页面控件
Var LanisPathLabel
Var LanisPathText
Var LanisBrowseButton
Var LanisDesktopCheck
Var LanisSpaceLabel
Var LanisToggleLink
Var LanisOptionsExpanded
; 用户选择与流程状态
Var LanisCreateDesktop
Var LanisRunAfterFinish
Var LanisInstallFinished
Var LanisExistingVersion
Var LanisVersionCompare

; ---------------------------------------------------------------------------
; 文案
; ---------------------------------------------------------------------------
!ifdef LANG_SIMPCHINESE
  LangString lanisTagline ${LANG_SIMPCHINESE} "简洁优雅的 Markdown 编辑器"
  LangString lanisInstallNow ${LANG_SIMPCHINESE} "立即安装"
  LangString lanisShowOptions ${LANG_SIMPCHINESE} "自定义选项"
  LangString lanisHideOptions ${LANG_SIMPCHINESE} "收起选项"
  LangString lanisInstallDir ${LANG_SIMPCHINESE} "安装位置"
  LangString lanisBrowse ${LANG_SIMPCHINESE} "浏览"
  LangString lanisSelectDir ${LANG_SIMPCHINESE} "选择 ${PRODUCTNAME} 的安装位置"
  LangString lanisDesktopShortcut ${LANG_SIMPCHINESE} "创建桌面快捷方式"
  LangString lanisSpaceRequired ${LANG_SIMPCHINESE} "所需空间 "
  LangString lanisSpaceFree ${LANG_SIMPCHINESE} "可用空间 "
  LangString lanisFoundPrefix ${LANG_SIMPCHINESE} "已安装 v"
  LangString lanisFoundUpgrade ${LANG_SIMPCHINESE} "，将升级到 v${VERSION}"
  LangString lanisFoundSame ${LANG_SIMPCHINESE} "，将重新安装"
  LangString lanisFoundDowngrade ${LANG_SIMPCHINESE} "，将降级到 v${VERSION}"
  LangString lanisInvalidDir ${LANG_SIMPCHINESE} "请选择有效的安装位置，例如 C:\Users\你的用户名\AppData\Local\${PRODUCTNAME}。"
  LangString lanisNoSpace ${LANG_SIMPCHINESE} "所选磁盘空间不足，请更换安装位置。"
  LangString lanisDowngradeBlocked ${LANG_SIMPCHINESE} "已安装更新版本的 ${PRODUCTNAME}，当前安装包不支持降级。"
  LangString lanisInstalling ${LANG_SIMPCHINESE} "正在安装 ${PRODUCTNAME}"
  LangString lanisFinishTitle ${LANG_SIMPCHINESE} "安装完成"
  LangString lanisFinishSubtitle ${LANG_SIMPCHINESE} "${PRODUCTNAME} 已准备就绪，开始你的写作吧"
  LangString lanisLaunch ${LANG_SIMPCHINESE} "立即体验"
  LangString lanisDone ${LANG_SIMPCHINESE} "完成"
  LangString lanisConfirmQuit ${LANG_SIMPCHINESE} "安装尚未完成，确定要退出吗？"
  LangString lanisInstallFailed ${LANG_SIMPCHINESE} "安装过程中出现错误，可查看下方详细信息，关闭窗口即可退出。"
!endif

!ifdef LANG_ENGLISH
  LangString lanisTagline ${LANG_ENGLISH} "A clean and elegant Markdown editor"
  LangString lanisInstallNow ${LANG_ENGLISH} "Install Now"
  LangString lanisShowOptions ${LANG_ENGLISH} "Options"
  LangString lanisHideOptions ${LANG_ENGLISH} "Hide options"
  LangString lanisInstallDir ${LANG_ENGLISH} "Location"
  LangString lanisBrowse ${LANG_ENGLISH} "Browse"
  LangString lanisSelectDir ${LANG_ENGLISH} "Choose where to install ${PRODUCTNAME}"
  LangString lanisDesktopShortcut ${LANG_ENGLISH} "Create a desktop shortcut"
  LangString lanisSpaceRequired ${LANG_ENGLISH} "Required "
  LangString lanisSpaceFree ${LANG_ENGLISH} "Available "
  LangString lanisFoundPrefix ${LANG_ENGLISH} "Installed v"
  LangString lanisFoundUpgrade ${LANG_ENGLISH} ", will be upgraded to v${VERSION}"
  LangString lanisFoundSame ${LANG_ENGLISH} ", will be reinstalled"
  LangString lanisFoundDowngrade ${LANG_ENGLISH} ", will be downgraded to v${VERSION}"
  LangString lanisInvalidDir ${LANG_ENGLISH} "Please choose a valid install location."
  LangString lanisNoSpace ${LANG_ENGLISH} "Not enough disk space. Please choose another location."
  LangString lanisDowngradeBlocked ${LANG_ENGLISH} "A newer version of ${PRODUCTNAME} is installed and downgrades are not allowed."
  LangString lanisInstalling ${LANG_ENGLISH} "Installing ${PRODUCTNAME}"
  LangString lanisFinishTitle ${LANG_ENGLISH} "Installation complete"
  LangString lanisFinishSubtitle ${LANG_ENGLISH} "${PRODUCTNAME} is ready. Start writing."
  LangString lanisLaunch ${LANG_ENGLISH} "Launch"
  LangString lanisDone ${LANG_ENGLISH} "Done"
  LangString lanisConfirmQuit ${LANG_ENGLISH} "Setup is not complete. Are you sure you want to quit?"
  LangString lanisInstallFailed ${LANG_ENGLISH} "An error occurred during installation. See the details below, then close the window to exit."
!endif

; ---------------------------------------------------------------------------
; 布局辅助宏
; ---------------------------------------------------------------------------

; 按当前 DPI 把 96 DPI 下的像素值换算为实际像素
!macro LanisScale _out _px
  IntOp ${_out} ${_px} * $LanisDpi
  IntOp ${_out} ${_out} / 96
!macroend
!define LanisScale "!insertmacro LanisScale"

; 把一组 96 DPI 坐标换算到 LanisX/Y/W/H
!macro LanisPlace _x _y _w _h
  ${LanisScale} $LanisX ${_x}
  ${LanisScale} $LanisY ${_y}
  ${LanisScale} $LanisW ${_w}
  ${LanisScale} $LanisH ${_h}
!macroend
!define LanisPlace "!insertmacro LanisPlace"

; 在当前 nsDialogs 页面创建文本控件（静态控件自带 SS_NOTIFY，可作为扁平按钮/链接响应点击）
!macro LanisCreateText _out _x _y _w _h _style _font _fg _bg _text
  ${LanisPlace} ${_x} ${_y} ${_w} ${_h}
  ; _text 由调用方传入含引号的完整字符串（可能内含语言字符串与变量），此处不能再加引号
  nsDialogs::CreateControl STATIC ${__NSD_Label_STYLE}|${_style} ${__NSD_Label_EXSTYLE} $LanisX $LanisY $LanisW $LanisH ${_text}
  Pop ${_out}
  SendMessage ${_out} ${WM_SETFONT} ${_font} 1
  SetCtlColors ${_out} ${_fg} ${_bg}
!macroend
!define LanisCreateText "!insertmacro LanisCreateText"

; 在当前 nsDialogs 页面水平居中放置 Logo，_y 为 96 DPI 下的纵坐标
!macro LanisCreateLogo _y
  ${LanisScale} $LanisY ${_y}
  IntOp $LanisX $LanisClientW - $LanisLogoSize
  IntOp $LanisX $LanisX / 2
  nsDialogs::CreateControl STATIC ${__NSD_Bitmap_STYLE}|${SS_CENTERIMAGE} 0 $LanisX $LanisY $LanisLogoSize $LanisLogoSize ""
  Pop $LanisW
  SendMessage $LanisW ${STM_SETIMAGE} ${IMAGE_BITMAP} $LanisLogoBitmap
!macroend
!define LanisCreateLogo "!insertmacro LanisCreateLogo"

; 按 DPI 选中的尺寸释放对应 Logo 位图（避免运行时缩放导致锯齿）
!macro LanisExtractLogo _size
  ${If} $LanisLogoSize = ${_size}
    File "/oname=$PLUGINSDIR\lanis-logo.bmp" "${LANISMD_NSIS_DIR}\assets\logo-${_size}.bmp"
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------
; 外壳初始化
; ---------------------------------------------------------------------------

; 由 MUI2 的 MUI_CUSTOMFUNCTION_GUIINIT 调用
Function LanisUI.onGUIInit
  InitPluginsDir
  StrCpy $LanisCreateDesktop 1
  StrCpy $LanisRunAfterFinish 0
  StrCpy $LanisInstallFinished 0
  StrCpy $LanisOptionsExpanded 0
  Call LanisUI.InitDpi
  Call LanisUI.InitFonts
  Call LanisUI.InitLogo
  Call LanisUI.ResizeWindow
  Call LanisUI.HideChrome
FunctionEnd

Function LanisUI.InitDpi
  ; GetDpiForWindow 需要 Win10 1607+，旧系统回退到屏幕 DPI
  StrCpy $0 0
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  ${If} $0 = 0
    System::Call "user32::GetDC(p 0) p .r1"
    System::Call "gdi32::GetDeviceCaps(p r1, i 90) i .r0"
    System::Call "user32::ReleaseDC(p 0, p r1)"
  ${EndIf}
  ${If} $0 < 96
    StrCpy $0 96
  ${EndIf}
  StrCpy $LanisDpi $0
FunctionEnd

Function LanisUI.InitFonts
  ; CreateFont 的字号单位为磅，NSIS 会按系统 DPI 换算
  CreateFont $LanisFontTitle "${LANIS_FONT_FACE}" 22 700
  CreateFont $LanisFontSubtitle "${LANIS_FONT_FACE}" 10 400
  CreateFont $LanisFontBody "${LANIS_FONT_FACE}" 9 400
  CreateFont $LanisFontButton "${LANIS_FONT_FACE}" 11 700
FunctionEnd

Function LanisUI.InitLogo
  ; 选择不小于目标尺寸的最小位图
  ${LanisScale} $0 ${LANIS_LOGO_BASE}
  ${If} $0 <= 80
    StrCpy $LanisLogoSize 80
  ${ElseIf} $0 <= 100
    StrCpy $LanisLogoSize 100
  ${ElseIf} $0 <= 120
    StrCpy $LanisLogoSize 120
  ${ElseIf} $0 <= 140
    StrCpy $LanisLogoSize 140
  ${ElseIf} $0 <= 160
    StrCpy $LanisLogoSize 160
  ${ElseIf} $0 <= 200
    StrCpy $LanisLogoSize 200
  ${Else}
    StrCpy $LanisLogoSize 240
  ${EndIf}
  !insertmacro LanisExtractLogo 80
  !insertmacro LanisExtractLogo 100
  !insertmacro LanisExtractLogo 120
  !insertmacro LanisExtractLogo 140
  !insertmacro LanisExtractLogo 160
  !insertmacro LanisExtractLogo 200
  !insertmacro LanisExtractLogo 240
  ; 位图句柄在各页面间共享，随进程退出释放
  System::Call "user32::LoadImage(p 0, w '$PLUGINSDIR\lanis-logo.bmp', i ${IMAGE_BITMAP}, i 0, i 0, i ${LR_LOADFROMFILE}) p .s"
  Pop $LanisLogoBitmap
FunctionEnd

Function LanisUI.ResizeWindow
  ${LanisScale} $R0 ${LANIS_UI_WIDTH}
  ${LanisScale} $R1 ${LANIS_UI_HEIGHT}
  StrCpy $LanisClientW $R0
  StrCpy $LanisClientH $R1

  ; 用当前窗口与客户区的差值得到边框尺寸，从而让客户区恰好等于目标尺寸
  System::Call "*(i 0, i 0, i 0, i 0) p .R2"
  System::Call "user32::GetWindowRect(p $HWNDPARENT, p R2)"
  System::Call "*$R2(i .R3, i .R4, i .R5, i .R6)"
  IntOp $R5 $R5 - $R3
  IntOp $R6 $R6 - $R4
  System::Call "user32::GetClientRect(p $HWNDPARENT, p R2)"
  System::Call "*$R2(i, i, i .R7, i .R8)"
  System::Free $R2

  IntOp $R7 $R5 - $R7
  IntOp $R8 $R6 - $R8
  IntOp $R7 $R7 + $R0
  IntOp $R8 $R8 + $R1

  ; 以原窗口中心为基准重新定位，避免放大后偏离屏幕中央
  IntOp $R9 $R5 - $R7
  IntOp $R9 $R9 / 2
  IntOp $R3 $R3 + $R9
  IntOp $R9 $R6 - $R8
  IntOp $R9 $R9 / 2
  IntOp $R4 $R4 + $R9
  ${If} $R4 < 0
    StrCpy $R4 0
  ${EndIf}
  System::Call "user32::SetWindowPos(p $HWNDPARENT, p 0, i R3, i R4, i R7, i R8, i ${LANIS_SWP_FLAGS})"

  ; 页面占位控件 1018 决定 nsDialogs 页面的位置与大小，铺满整个客户区
  GetDlgItem $R2 $HWNDPARENT 1018
  System::Call "user32::SetWindowPos(p R2, p 0, i 0, i 0, i R0, i R1, i ${LANIS_SWP_FLAGS})"
FunctionEnd

; NSIS 切换页面时会重新设置按钮可见性，因此每个页面展示前都需调用
Function LanisUI.HideChrome
  Push $0
  Push $1
  Push $2
  StrCpy $1 "${LANIS_CHROME_IDS} "
  ${Do}
    ; 逐个取出空格分隔的控件 ID
    StrCpy $2 0
    ${Do}
      StrCpy $0 $1 1 $2
      ${If} $0 == " "
      ${OrIf} $0 == ""
        ${ExitDo}
      ${EndIf}
      IntOp $2 $2 + 1
    ${Loop}
    ${If} $2 = 0
      ${ExitDo}
    ${EndIf}
    StrCpy $0 $1 $2
    IntOp $2 $2 + 1
    StrCpy $1 $1 "" $2
    GetDlgItem $0 $HWNDPARENT $0
    ${If} $0 <> 0
      ShowWindow $0 ${SW_HIDE}
    ${EndIf}
  ${Loop}
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; 由 MUI2 的 MUI_CUSTOMFUNCTION_ABORT 调用，Abort 即取消退出
Function LanisUI.onUserAbort
  ; 完成页关闭窗口属于正常退出，无需确认
  ${If} $LanisInstallFinished = 1
    Return
  ${EndIf}
  MessageBox MB_ICONQUESTION|MB_YESNO "$(lanisConfirmQuit)" IDYES +2
  Abort
FunctionEnd

; ---------------------------------------------------------------------------
; 旧版本检测与处理
; ---------------------------------------------------------------------------

; 读取已安装版本并与当前版本比较：LanisVersionCompare 为空表示未安装，否则为 1/0/-1
Function LanisUI.DetectPreviousInstall
  StrCpy $LanisVersionCompare ""
  StrCpy $LanisExistingVersion ""
  Call FindWixInstall
  ${If} $R6 != ""
    ReadRegStr $LanisExistingVersion HKLM "$R6" "DisplayVersion"
  ${Else}
    ReadRegStr $0 SHCTX "${UNINSTKEY}" ""
    ReadRegStr $1 SHCTX "${UNINSTKEY}" "UninstallString"
    ${If} "$0$1" == ""
      Return
    ${EndIf}
    ReadRegStr $LanisExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
  ${EndIf}
  ${If} $LanisExistingVersion == ""
    ; 无法读取版本号时按升级处理
    StrCpy $LanisVersionCompare 1
    Return
  ${EndIf}
  nsis_tauri_utils::SemverCompare "${VERSION}" $LanisExistingVersion
  Pop $LanisVersionCompare
FunctionEnd

; 旧的 NSIS 安装直接覆盖（与自动更新的行为一致，保留用户数据与快捷方式）；
; WiX(MSI) 安装沿用官方模板逻辑，先调用其卸载程序再继续
Function LanisUI.HandlePreviousInstall
  Call FindWixInstall
  ${If} $R6 == ""
    Return
  ${EndIf}
  StrCpy $WixMode 1
  StrCpy $R0 1
  StrCpy $R1 1
  Call PageLeaveReinstall
FunctionEnd

; ---------------------------------------------------------------------------
; 主页面
; ---------------------------------------------------------------------------

Function LanisUI.PageMain
  ; 被动模式（自动更新）不展示界面，但仍需处理 MSI 旧版本迁移
  ${If} $PassiveMode = 1
    Call LanisUI.HandlePreviousInstall
    Abort
  ${EndIf}

  Call LanisUI.DetectPreviousInstall
  Call LanisUI.HideChrome

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  SetCtlColors $0 "" ${LANIS_COLOR_BG}

  ${LanisCreateLogo} 40
  ${LanisCreateText} $0 0 132 ${LANIS_UI_WIDTH} 40 ${SS_CENTER} $LanisFontTitle ${LANIS_COLOR_TEXT} ${LANIS_COLOR_BG} "${PRODUCTNAME}"
  ${LanisCreateText} $0 0 174 ${LANIS_UI_WIDTH} 22 ${SS_CENTER} $LanisFontSubtitle ${LANIS_COLOR_MUTED} ${LANIS_COLOR_BG} "$(lanisTagline)  v${VERSION}"

  ; 已安装提示
  ${If} $LanisVersionCompare != ""
    ${If} $LanisVersionCompare = 0
      StrCpy $1 "$(lanisFoundSame)"
    ${ElseIf} $LanisVersionCompare = -1
      StrCpy $1 "$(lanisFoundDowngrade)"
    ${Else}
      StrCpy $1 "$(lanisFoundUpgrade)"
    ${EndIf}
    ${LanisCreateText} $0 0 200 ${LANIS_UI_WIDTH} 20 ${SS_CENTER} $LanisFontBody ${LANIS_COLOR_LINK} ${LANIS_COLOR_BG} "$(lanisFoundPrefix)$LanisExistingVersion$1"
  ${EndIf}

  ; 主按钮：用带背景色的静态控件实现扁平按钮
  ${LanisCreateText} $0 210 236 180 44 ${SS_CENTER}|${SS_CENTERIMAGE} $LanisFontButton ${LANIS_COLOR_ON_PRIMARY} ${LANIS_COLOR_PRIMARY} "$(lanisInstallNow)"
  ${NSD_OnClick} $0 LanisUI.OnInstallClick

  ; 自定义选项区域（默认收起）
  ${LanisCreateText} $LanisPathLabel 60 300 70 26 ${SS_CENTERIMAGE} $LanisFontBody ${LANIS_COLOR_TEXT} ${LANIS_COLOR_BG} "$(lanisInstallDir)"

  ${LanisPlace} 130 300 330 26
  nsDialogs::CreateControl EDIT ${__NSD_Text_STYLE} ${__NSD_Text_EXSTYLE} $LanisX $LanisY $LanisW $LanisH "$INSTDIR"
  Pop $LanisPathText
  SendMessage $LanisPathText ${WM_SETFONT} $LanisFontBody 1
  ${NSD_OnChange} $LanisPathText LanisUI.OnPathChange

  ${LanisCreateText} $LanisBrowseButton 468 300 72 26 ${SS_CENTER}|${SS_CENTERIMAGE} $LanisFontBody ${LANIS_COLOR_TEXT} ${LANIS_COLOR_SECONDARY} "$(lanisBrowse)"
  ${NSD_OnClick} $LanisBrowseButton LanisUI.OnBrowseClick

  ${LanisPlace} 130 336 200 22
  nsDialogs::CreateControl BUTTON ${__NSD_CheckBox_STYLE} ${__NSD_CheckBox_EXSTYLE} $LanisX $LanisY $LanisW $LanisH "$(lanisDesktopShortcut)"
  Pop $LanisDesktopCheck
  SendMessage $LanisDesktopCheck ${WM_SETFONT} $LanisFontBody 1
  SetCtlColors $LanisDesktopCheck ${LANIS_COLOR_TEXT} ${LANIS_COLOR_BG}
  ${If} $LanisCreateDesktop = 1
    ${NSD_Check} $LanisDesktopCheck
  ${EndIf}

  ${LanisCreateText} $LanisSpaceLabel 330 336 210 22 ${SS_RIGHT}|${SS_CENTERIMAGE} $LanisFontBody ${LANIS_COLOR_MUTED} ${LANIS_COLOR_BG} ""
  Call LanisUI.UpdateSpaceInfo

  ${LanisCreateText} $LanisToggleLink 400 368 140 20 ${SS_RIGHT} $LanisFontBody ${LANIS_COLOR_LINK} ${LANIS_COLOR_BG} "$(lanisShowOptions)"
  ${NSD_OnClick} $LanisToggleLink LanisUI.OnToggleOptions

  Call LanisUI.ApplyOptionsVisibility
  nsDialogs::Show
FunctionEnd

Function LanisUI.PageMainLeave
  ${NSD_GetText} $LanisPathText $0

  ; 仅接受 X:\ 开头的本地路径或 \\ 开头的网络路径
  StrCpy $1 $0 2 1
  StrCpy $2 $0 2
  ${If} $1 != ":\"
  ${AndIf} $2 != "\\"
    MessageBox MB_ICONEXCLAMATION "$(lanisInvalidDir)"
    Abort
  ${EndIf}

  ; 去掉末尾的反斜杠，保持与官方目录页一致的路径形式
  StrCpy $1 $0 1 -1
  ${If} $1 == "\"
    StrCpy $0 $0 -1
  ${EndIf}
  StrCpy $INSTDIR $0

  ; 磁盘空间检查（网络路径无法获取时跳过）
  StrCpy $1 $0 3
  ClearErrors
  ${DriveSpace} $1 "/D=F /S=M" $2
  ${IfNot} ${Errors}
    IntOp $3 ${ESTIMATEDSIZE} / 1024
    IntOp $3 $3 + 1
    ${If} $2 < $3
      MessageBox MB_ICONEXCLAMATION "$(lanisNoSpace)"
      Abort
    ${EndIf}
  ${EndIf}

  !if "${ALLOWDOWNGRADES}" == "false"
    ${If} $LanisVersionCompare == -1
      MessageBox MB_ICONSTOP "$(lanisDowngradeBlocked)"
      Abort
    ${EndIf}
  !endif

  ${NSD_GetState} $LanisDesktopCheck $1
  ${If} $1 == ${BST_CHECKED}
    StrCpy $LanisCreateDesktop 1
  ${Else}
    StrCpy $LanisCreateDesktop 0
  ${EndIf}

  !if "${STARTMENUFOLDER}" != ""
    ${If} $AppStartMenuFolder == ""
      StrCpy $AppStartMenuFolder "${STARTMENUFOLDER}"
    ${EndIf}
  !endif

  Call LanisUI.HandlePreviousInstall
FunctionEnd

Function LanisUI.OnInstallClick
  Pop $0
  SendMessage $HWNDPARENT ${LANIS_WM_GOTO_NEXT} 1 0
FunctionEnd

Function LanisUI.OnToggleOptions
  Pop $0
  ${If} $LanisOptionsExpanded = 1
    StrCpy $LanisOptionsExpanded 0
  ${Else}
    StrCpy $LanisOptionsExpanded 1
  ${EndIf}
  Call LanisUI.ApplyOptionsVisibility
FunctionEnd

Function LanisUI.ApplyOptionsVisibility
  ${If} $LanisOptionsExpanded = 1
    StrCpy $0 ${SW_SHOW}
    ${NSD_SetText} $LanisToggleLink "$(lanisHideOptions)"
  ${Else}
    StrCpy $0 ${SW_HIDE}
    ${NSD_SetText} $LanisToggleLink "$(lanisShowOptions)"
  ${EndIf}
  ShowWindow $LanisPathLabel $0
  ShowWindow $LanisPathText $0
  ShowWindow $LanisBrowseButton $0
  ShowWindow $LanisDesktopCheck $0
  ShowWindow $LanisSpaceLabel $0
FunctionEnd

Function LanisUI.OnBrowseClick
  Pop $0
  ${NSD_GetText} $LanisPathText $1
  nsDialogs::SelectFolderDialog "$(lanisSelectDir)" $1
  Pop $1
  ${If} $1 == error
  ${OrIf} $1 == ""
    Return
  ${EndIf}

  ; 所选目录不以产品名结尾时自动追加，避免文件直接散落到用户选择的父目录
  StrLen $2 "${PRODUCTNAME}"
  StrCpy $3 $1 "" -$2
  ${If} $3 != "${PRODUCTNAME}"
    StrCpy $4 $1 1 -1
    ${If} $4 == "\"
      StrCpy $1 $1 -1
    ${EndIf}
    StrCpy $1 "$1\${PRODUCTNAME}"
  ${EndIf}
  ${NSD_SetText} $LanisPathText $1
  Call LanisUI.UpdateSpaceInfo
FunctionEnd

Function LanisUI.OnPathChange
  Pop $0
  Call LanisUI.UpdateSpaceInfo
FunctionEnd

Function LanisUI.UpdateSpaceInfo
  IntOp $3 ${ESTIMATEDSIZE} / 1024
  IntOp $3 $3 + 1
  ${NSD_GetText} $LanisPathText $0
  StrCpy $1 $0 3
  ClearErrors
  ${DriveSpace} $1 "/D=F /S=M" $2
  ${If} ${Errors}
    ${NSD_SetText} $LanisSpaceLabel "$(lanisSpaceRequired)$3 MB"
  ${Else}
    ${NSD_SetText} $LanisSpaceLabel "$(lanisSpaceRequired)$3 MB  /  $(lanisSpaceFree)$2 MB"
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; 进度页（复用 MUI 安装页，仅重排控件）
; ---------------------------------------------------------------------------

Function LanisUI.InstFilesShow
  Call LanisUI.HideChrome

  ; nsDialogs 会把内层页面的颜色请求转发给外层窗口，因此刷背景色要设置在外层
  SetCtlColors $HWNDPARENT "" ${LANIS_COLOR_BG}

  ; 内层页面对话框默认不随占位控件缩放，这里手动铺满客户区
  FindWindow $R0 "#32770" "" $HWNDPARENT
  System::Call "user32::SetWindowPos(p R0, p 0, i 0, i 0, i $LanisClientW, i $LanisClientH, i ${LANIS_SWP_FLAGS})"

  ; 隐藏详情列表、"显示细节"按钮与原生图标，失败时再恢复列表
  GetDlgItem $R1 $R0 1016
  ShowWindow $R1 ${SW_HIDE}
  GetDlgItem $R1 $R0 1027
  ShowWindow $R1 ${SW_HIDE}
  GetDlgItem $R1 $R0 1029
  ShowWindow $R1 ${SW_HIDE}

  ; Logo
  ${LanisScale} $R2 56
  IntOp $R3 $LanisClientW - $LanisLogoSize
  IntOp $R3 $R3 / 2
  System::Call "user32::CreateWindowEx(i 0, w 'STATIC', w '', i 0x5000000E, i R3, i R2, i $LanisLogoSize, i $LanisLogoSize, p R0, p 0, p 0, p 0) p .R1"
  SendMessage $R1 ${STM_SETIMAGE} ${IMAGE_BITMAP} $LanisLogoBitmap

  ; 标题（原生 1006 会被 NSIS 持续改写为当前操作，不能复用）
  ${LanisPlace} 0 156 ${LANIS_UI_WIDTH} 36
  System::Call "user32::CreateWindowEx(i 0, w 'STATIC', w '$(lanisInstalling)', i 0x50000001, i $LanisX, i $LanisY, i $LanisW, i $LanisH, p R0, p 0, p 0, p 0) p .R1"
  SendMessage $R1 ${WM_SETFONT} $LanisFontTitle 1
  SetCtlColors $R1 ${LANIS_COLOR_TEXT} ${LANIS_COLOR_BG}

  ; 进度条：关闭系统主题后才能自定义前后景色
  GetDlgItem $R1 $R0 1004
  ${LanisPlace} 90 228 420 6
  System::Call "user32::SetWindowPos(p R1, p 0, i $LanisX, i $LanisY, i $LanisW, i $LanisH, i ${LANIS_SWP_FLAGS})"
  System::Call "uxtheme::SetWindowTheme(p R1, w ' ', w ' ')"
  SendMessage $R1 ${PBM_SETBKCOLOR} 0 ${LANIS_COLORREF_TRACK}
  SendMessage $R1 ${PBM_SETBARCOLOR} 0 ${LANIS_COLORREF_BAR}

  ; 当前步骤文字（1006 由 NSIS 维护，仅调整位置与颜色）
  GetDlgItem $R1 $R0 1006
  ${LanisPlace} 90 244 420 20
  System::Call "user32::SetWindowPos(p R1, p 0, i $LanisX, i $LanisY, i $LanisW, i $LanisH, i ${LANIS_SWP_FLAGS})"
  SetCtlColors $R1 ${LANIS_COLOR_MUTED} ${LANIS_COLOR_BG}
FunctionEnd

Function .onInstFailed
  ${If} ${Silent}
    Return
  ${EndIf}
  ; 恢复详情列表，方便用户排查失败原因
  FindWindow $0 "#32770" "" $HWNDPARENT
  GetDlgItem $1 $0 1016
  ${LanisPlace} 90 276 420 108
  System::Call "user32::SetWindowPos(p r1, p 0, i $LanisX, i $LanisY, i $LanisW, i $LanisH, i ${LANIS_SWP_FLAGS})"
  ShowWindow $1 ${SW_SHOW}
  ${If} $PassiveMode <> 1
    MessageBox MB_ICONEXCLAMATION "$(lanisInstallFailed)"
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; 完成页
; ---------------------------------------------------------------------------

Function LanisUI.PageFinish
  StrCpy $LanisInstallFinished 1
  Call SkipIfPassive
  Call LanisUI.HideChrome

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  SetCtlColors $0 "" ${LANIS_COLOR_BG}

  ${LanisCreateLogo} 48
  ${LanisCreateText} $0 0 142 ${LANIS_UI_WIDTH} 40 ${SS_CENTER} $LanisFontTitle ${LANIS_COLOR_TEXT} ${LANIS_COLOR_BG} "$(lanisFinishTitle)"
  ${LanisCreateText} $0 0 184 ${LANIS_UI_WIDTH} 22 ${SS_CENTER} $LanisFontSubtitle ${LANIS_COLOR_MUTED} ${LANIS_COLOR_BG} "$(lanisFinishSubtitle)"

  ${LanisCreateText} $0 210 236 180 44 ${SS_CENTER}|${SS_CENTERIMAGE} $LanisFontButton ${LANIS_COLOR_ON_PRIMARY} ${LANIS_COLOR_PRIMARY} "$(lanisLaunch)"
  ${NSD_OnClick} $0 LanisUI.OnLaunchClick

  ${LanisCreateText} $0 274 286 100 22 ${SS_CENTER}|${SS_CENTERIMAGE} $LanisFontBody ${LANIS_COLOR_LINK} ${LANIS_COLOR_BG} "$(lanisDone)"
  ${NSD_OnClick} $0 LanisUI.OnDoneClick

  nsDialogs::Show
FunctionEnd

Function LanisUI.PageFinishLeave
  ${If} $LanisRunAfterFinish = 1
    Call RunMainBinary
  ${EndIf}
FunctionEnd

Function LanisUI.OnLaunchClick
  Pop $0
  StrCpy $LanisRunAfterFinish 1
  SendMessage $HWNDPARENT ${LANIS_WM_GOTO_NEXT} 1 0
FunctionEnd

Function LanisUI.OnDoneClick
  Pop $0
  StrCpy $LanisRunAfterFinish 0
  SendMessage $HWNDPARENT ${LANIS_WM_GOTO_NEXT} 1 0
FunctionEnd