on run
    set currentPath to POSIX path of (path to me as string)
    set parentPath to do shell script "dirname " & quoted form of currentPath
    set scriptPath to parentPath & "/main.py"
    
    -- PATH 설정 및 Python3 경로 찾기 및 실행
    do shell script "export PATH=\"/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin:$PATH\" && cd " & quoted form of parentPath & " && python3 " & quoted form of scriptPath
end run

