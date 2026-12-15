# EXPERIMENTAL (Windows, UI Automation): polls the Claude / ChatGPT / Perplexity desktop apps for a "Stop" button.
# Prints "<App> 1|0" on stdout. Only button names are compared; no other UI text is read or printed.
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$apps = @{ 'Claude' = 'claude'; 'ChatGPT' = 'chatgpt'; 'Perplexity' = 'perplexity' }
$stop = '^(Stop|Stop generating|Stop response|Stop streaming)$'
$last = @{}
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
while ($true) {
  foreach ($a in $apps.Keys) {
    $v = 0
    foreach ($p in (Get-Process -Name $apps[$a] -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })) {
      try {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
        foreach ($b in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) { if ($b.Current.Name -match $stop) { $v = 1; break } }
      } catch { }
    }
    if ($last[$a] -ne $v) { $last[$a] = $v; Write-Output "$a $v"; [Console]::Out.Flush() }
  }
  Start-Sleep -Milliseconds 1500
}
