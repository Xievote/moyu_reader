' 静读 · 双击后台启动（全程无控制台黑框）
'
' 双击 .vbs 由 wscript.exe 执行，本身就不产生控制台；
' electron.exe 是 GUI 程序，WshShell.Run 第三个参数用 False 立即返回，
' 脚本退出后静读继续运行，托盘常驻不受影响。
Option Explicit

Dim fso, sh, root, exe

' 若被 cscript.exe（带控制台的宿主）执行，改用无控制台的 wscript.exe 重新运行自身，
' 保证 Electron 永远不附着任何控制台，关闭终端不会波及它。
If LCase(Right(WScript.FullName, 11)) = "cscript.exe" Then
  CreateObject("WScript.Shell").Run "wscript.exe """ & WScript.ScriptFullName & """", 1, False
  WScript.Quit
End If

Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
exe = root & "\node_modules\electron\dist\electron.exe"

If Not fso.FileExists(exe) Then
  MsgBox "未找到 Electron 运行时。" & vbCrLf & _
         "请先在本目录执行：npm install", 48, "静读"
  WScript.Quit 1
End If

Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root

' 部分 IDE / 沙箱会注入该变量，使 Electron 退化成纯 Node 模式后静默退出
On Error Resume Next
sh.Environment("PROCESS").Remove "ELECTRON_RUN_AS_NODE"
On Error GoTo 0

' 1 = 正常显示并激活主窗口；False = 不等待，启动脚本立即退出
sh.Run """" & exe & """ """ & root & """", 1, False
