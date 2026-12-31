# לפני שמחליפים את dsviz.jar: התהליך השקט שמחכה לשאלות מהמורה (HomeworkCheck) רץ כל עוד VS Code / IntelliJ פתוחים, ונועל אותו.
# התוכנות מפעילות אותו שוב לבד אחרי כמה דקות.
@(Get-CimInstance Win32_Process -Filter "Name='java.exe' OR Name='javaw.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*il.lamerhav.dsviz.HomeworkCheck*' }) | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
