# 장기 게임 (Janggi) - Web Ready

이 프로젝트는 Pygame으로 제작된 프리미엄 장기 게임입니다. 웹 브라우저에서도 작동할 수 있도록 `asyncio` 호환성이 추가되었습니다.

## GitHub에 올리는 방법

1. GitHub에서 새 저장소(Repository)를 생성합니다.
2. 터미널(또는 아래 명령)에서 다음을 실행하여 GitHub 저장소와 연결하고 푸시합니다:
   ```bash
   git remote add origin https://github.com/사용자이름/저장소이름.git
   git branch -M main
   git push -u origin main
   ```

## Render를 이용하여 웹에 게시하는 방법

장기 게임을 웹에서 실행하려면 `pygbag`를 사용하여 WebAssembly(WASM)로 변환해야 합니다.

### 1. 로컬에서 웹 버전 빌드하기
터미널에서 프로젝트 폴더로 이동한 후 다음 명령을 실행하세요:
```bash
# pygbag 설치 (없을 경우)
pip install pygbag

# 웹 버전 빌드
python3 -m pygbag --build .
```
이 명령을 실행하면 `build/web` 폴더가 생성됩니다.

### 2. Render에 배포하기
1. [Render](https://render.com/)에 로그인합니다.
2. **New +** 버튼을 누르고 **Static Site**를 선택합니다.
3. GitHub 저장소를 연결합니다.
4. 설정값:
   - **Build Command**: `pip install pygbag && python3 -m pygbag --build .`
   - **Publish Directory**: `build/web`
5. **Create Static Site**를 클릭하면 배포가 시작됩니다!

이제 생성된 URL로 접속하면 브라우저에서 장기 게임을 즐길 수 있습니다.
