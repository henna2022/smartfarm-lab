# Pyodide 314.0.7 (셀프호스팅)

STEP 2 학습(`lib/trainPy.ts` train.py)을 브라우저 안 Python으로 돌리는 런타임입니다. 실행 중 외부 네트워크로 나가지 않게 여기 둡니다.

- `pyodide.mjs` · `pyodide.asm.mjs` · `pyodide.asm.wasm` · `python_stdlib.zip` · `pyodide-lock.json`: npm `pyodide@314.0.7` 패키지 그대로
- `numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl`: `https://cdn.jsdelivr.net/pyodide/v314.0.7/full/` 에서 받음. SHA-256 은 `pyodide-lock.json` 의 numpy 항목과 같음(a292c1f5…7fabdf)
- 라이선스: Pyodide MPL-2.0, CPython PSF, NumPy BSD-3-Clause

버전을 올릴 때는 다섯 파일과 numpy 휠을 같은 버전으로 함께 바꾸고, 휠 지문을 새 lock 파일과 맞춰 봅니다.
