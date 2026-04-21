#!/bin/bash
cd "$(dirname "$0")"

# PATH에 Python 경로 추가
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

# Python3 경로 찾기
PYTHON3=$(which python3)

# pygame이 설치된 Python 사용
if [ -z "$PYTHON3" ]; then
    echo "Python3를 찾을 수 없습니다."
    exit 1
fi

# 실행
exec "$PYTHON3" main.py

