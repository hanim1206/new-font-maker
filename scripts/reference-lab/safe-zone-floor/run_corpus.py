# 저장소 추출기(noto_guide_corpus.py)를 노토가 아닌 폰트에도 돌린다. 추출기는 노토 파일 지문(SHA)만 받으므로 그 값만 바꿔 준다. 추출기 코드는 안 고친다.
import sys,hashlib
import _paths
import medial_guide_extractor as medial
font=sys.argv[sys.argv.index('--font')+1]
medial.G0_FONT_SHA256=hashlib.sha256(open(font,'rb').read()).hexdigest()
import noto_guide_corpus as n
n.main()
