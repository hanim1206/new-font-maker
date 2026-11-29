"""평균 칸 추출기의 경로. 환경 변수로 바꿀 수 있다."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('SAFE_ZONE_REPO') or os.path.abspath(os.path.join(HERE, '..', '..', '..'))
FONTS = os.environ.get('SAFE_ZONE_FONTS') or os.path.join(REPO, '.reference-fonts', 'safe-zone')      # 커밋 금지(.gitignore)
WORK = os.environ.get('SAFE_ZONE_WORK') or os.path.join(REPO, '.reference-cache', 'safe-zone-floor')  # 커밋 금지(.gitignore)
OUT = os.environ.get('SAFE_ZONE_OUT') or os.path.join(WORK, 'out')
MODEL = os.path.join(REPO, 'public', 'noto-preset', 'model.json')
LAB = os.path.join(REPO, 'scripts', 'reference-lab')
for d in (WORK, OUT): os.makedirs(d, exist_ok=True)
if LAB not in sys.path: sys.path.insert(0, LAB)
# 본문용 고딕 설계 뿌리 8개: 이름 → (보통 굵기 파일, 가변 폰트면 굵기 값)
ROOTS = {'Noto': ('NotoSansKR[wght].ttf', 400), 'Pretendard': ('Pretendard-Regular.ttf', None), 'SUIT': ('SUIT-Regular.ttf', None),
         '42dot': ('42dotSans[wght].ttf', 400), 'KakaoSmall': ('KakaoSmallSans-Regular.ttf', None), 'NanumGothic': ('NanumGothic-Regular.ttf', None),
         'GothicA1': ('GothicA1-Regular.ttf', None), 'IBMPlex': ('IBMPlexSansKR-Regular.ttf', None)}
# 굵은 벌(400→900 견줌용): 이름 → (파일, 가변 굵기 값, 굵기 이름)
HEAVY = {'Noto': ('NotoSansKR[wght].ttf', 900, 900), 'Pretendard': ('Pretendard-Black.ttf', None, 900), 'SUIT': ('SUIT-Heavy.ttf', None, 900),
         'GothicA1': ('GothicA1-Black.ttf', None, 900), '42dot': ('42dotSans[wght].ttf', 800, 800), 'NanumGothic': ('NanumGothic-ExtraBold.ttf', None, 800),
         'IBMPlex': ('IBMPlexSansKR-Bold.ttf', None, 700), 'KakaoSmall': ('KakaoSmallSans-Bold.ttf', None, 700)}
