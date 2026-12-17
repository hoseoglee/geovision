// 첫 화면·약관 문구 — 10개 언어. 키가 없으면 영어 → 한국어 순으로 대신 쓴다.
window.GV_LANGS = [
  ['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['vi', 'Tiếng Việt'],
];
window.GV_I18N = {
  ko: {
    title: '전 세계 공개 카메라를 한 지구본에서',
    sub: '도로청·관광청·도시 웹캠과 유튜브 라이브캠 13만여 대. 보고 싶은 곳을 누르면 지금 그곳 모습이 바로 나옵니다.',
    f1t: '누르면 바로 재생', f1d: '지구본에서 점을 누르거나 목록에서 명소를 고르면 실시간 영상·최신 사진이 그 자리에서 열립니다.',
    f2t: '명소부터 거리까지', f2d: '에펠탑·후지산 같은 랜드마크, 나라별 관광명소, 도시 교통 카메라까지 한곳에 모았습니다.',
    f3t: '보고 싶은 곳을 추천하세요', f3d: '추천한 곳은 검토 뒤 공개 카메라를 찾아 지도에 더합니다. 처리 결과도 알려 드립니다.',
    ctaT: '무료로 가입하고 시작하기', ctaD: '쓰시는 계정으로 한 번 누르면 가입과 로그인이 끝나고 지도가 열립니다.',
    cont: '{p}(으)로 계속하기', welcome: '{n}님, 다시 오셨네요', open: '지도 열기', logout: '로그아웃',
    mapLang: '지도 화면은 지금 한국어로만 나옵니다.', privacyNote: '이름·이메일·프로필 사진만 받으며, 다른 곳에 쓰거나 팔지 않습니다.',
    agree: '계속하면 {terms}과 {privacy}에 동의하는 것으로 봅니다.', terms: '이용약관', privacy: '개인정보처리방침',
    noProv: '로그인을 준비하고 있습니다. 잠시 뒤 다시 와 주세요.', loginErr: '로그인하지 못했습니다. 다시 시도해 주세요.',
    loading: '불러오는 중…', safe: '이미 공개된 카메라만 다룹니다. 개인 카메라나 사적인 공간은 싣지 않습니다.',
    credit: '카메라 영상의 권리는 각 제공처에 있습니다.', lang: '언어', back: '첫 화면으로',
  },
  en: {
    title: "The world's public cameras on one globe",
    sub: 'Over 130,000 road, tourism and city webcams plus YouTube live cams. Tap a place and see what it looks like right now.',
    f1t: 'Tap to play', f1d: 'Tap a dot on the globe or pick a landmark from the list — live video or the latest image opens right there.',
    f2t: 'From landmarks to streets', f2d: 'Landmarks like the Eiffel Tower and Mt. Fuji, top sights by country, and city traffic cameras in one place.',
    f3t: 'Suggest a place', f3d: "Tell us where you'd like to look. We review it, find public cameras and add them to the map — and let you know.",
    ctaT: 'Sign up free and start', ctaD: 'One tap with an account you already use signs you up, logs you in and opens the map.',
    cont: 'Continue with {p}', welcome: 'Welcome back, {n}', open: 'Open the map', logout: 'Log out',
    mapLang: 'The map screen is currently in Korean only.', privacyNote: 'We only receive your name, email and profile picture — never sold or used elsewhere.',
    agree: 'By continuing you agree to the {terms} and {privacy}.', terms: 'Terms of Use', privacy: 'Privacy Policy',
    noProv: "Sign-in is being set up. Please check back soon.", loginErr: "Sign-in didn't finish. Please try again.",
    loading: 'Loading…', safe: 'Only cameras that are already public. No private cameras or private spaces.',
    credit: 'Camera footage belongs to each provider.', lang: 'Language', back: 'Back to home',
  },
  ja: {
    title: '世界の公開カメラを、ひとつの地球儀で',
    sub: '道路局・観光局・都市のライブカメラとYouTubeライブカメラ13万台以上。見たい場所をタップすると、今の様子がすぐに映ります。',
    f1t: 'タップですぐ再生', f1d: '地球儀の点をタップするか一覧から名所を選ぶと、ライブ映像や最新の画像がその場で開きます。',
    f2t: '名所から街角まで', f2d: 'エッフェル塔や富士山などのランドマーク、国別の観光名所、都市の交通カメラまで一か所に。',
    f3t: '見たい場所をリクエスト', f3d: 'リクエストされた場所は確認のうえ公開カメラを探して地図に追加し、結果もお知らせします。',
    ctaT: '無料で登録して始める', ctaD: 'お使いのアカウントでワンタップ。登録とログインが済むと地図が開きます。',
    cont: '{p}で続ける', welcome: '{n}さん、おかえりなさい', open: '地図を開く', logout: 'ログアウト',
    mapLang: '地図画面は現在、韓国語のみです。', privacyNote: '受け取るのは名前・メール・プロフィール画像だけで、他の用途に使ったり販売したりしません。',
    agree: '続行すると{terms}と{privacy}に同意したものとみなされます。', terms: '利用規約', privacy: 'プライバシーポリシー',
    noProv: 'ログインを準備中です。しばらくしてからお越しください。', loginErr: 'ログインできませんでした。もう一度お試しください。',
    loading: '読み込み中…', safe: 'すでに公開されているカメラのみを扱います。個人のカメラや私的な空間は載せません。',
    credit: 'カメラ映像の権利は各提供元にあります。', lang: '言語', back: 'トップへ',
  },
  'zh-CN': {
    title: '一个地球仪，看遍全球公开摄像头',
    sub: '道路、旅游局、城市网络摄像头及 YouTube 直播摄像头超过 13 万个。点击想看的地方，立即看到那里此刻的样子。',
    f1t: '点击即播放', f1d: '点击地球仪上的点，或从列表中选择名胜，实时画面或最新图片立刻打开。',
    f2t: '从名胜到街头', f2d: '埃菲尔铁塔、富士山等地标，各国热门景点，以及城市交通摄像头，尽在一处。',
    f3t: '推荐你想看的地方', f3d: '我们会审核你推荐的地点，寻找公开摄像头并加入地图，并告诉你结果。',
    ctaT: '免费注册，马上开始', ctaD: '用你常用的账号点一下，即可完成注册和登录并打开地图。',
    cont: '使用 {p} 继续', welcome: '{n}，欢迎回来', open: '打开地图', logout: '退出登录',
    mapLang: '地图页面目前仅提供韩语。', privacyNote: '我们只获取姓名、邮箱和头像，绝不出售或用于其他用途。',
    agree: '继续即表示你同意{terms}和{privacy}。', terms: '使用条款', privacy: '隐私政策',
    noProv: '登录功能正在准备中，请稍后再来。', loginErr: '登录未完成，请重试。',
    loading: '加载中…', safe: '只收录已公开的摄像头，不收录私人摄像头或私密空间。',
    credit: '摄像头画面的权利归各提供方所有。', lang: '语言', back: '返回首页',
  },
  'zh-TW': {
    title: '一顆地球儀，看遍全球公開攝影機',
    sub: '道路、觀光局、城市網路攝影機及 YouTube 直播攝影機超過 13 萬支。點一下想看的地方，立刻看到那裡此刻的樣子。',
    f1t: '點一下就播放', f1d: '點地球儀上的點，或從清單選擇名勝，即時畫面或最新影像立刻開啟。',
    f2t: '從名勝到街頭', f2d: '艾菲爾鐵塔、富士山等地標、各國熱門景點，以及城市交通攝影機，一次看齊。',
    f3t: '推薦你想看的地方', f3d: '我們會審核你推薦的地點，尋找公開攝影機加入地圖，並告訴你結果。',
    ctaT: '免費註冊，馬上開始', ctaD: '用你常用的帳號點一下，即可完成註冊與登入並開啟地圖。',
    cont: '使用 {p} 繼續', welcome: '{n}，歡迎回來', open: '開啟地圖', logout: '登出',
    mapLang: '地圖頁面目前僅提供韓語。', privacyNote: '我們只取得姓名、電子郵件與大頭貼，絕不出售或挪作他用。',
    agree: '繼續即表示你同意{terms}與{privacy}。', terms: '使用條款', privacy: '隱私權政策',
    noProv: '登入功能準備中，請稍後再來。', loginErr: '登入未完成，請再試一次。',
    loading: '載入中…', safe: '只收錄已公開的攝影機，不收錄私人攝影機或私密空間。',
    credit: '攝影機畫面的權利屬於各提供者。', lang: '語言', back: '回到首頁',
  },
  es: {
    title: 'Las cámaras públicas del mundo en un solo globo',
    sub: 'Más de 130.000 cámaras de tráfico, turismo y ciudades, además de cámaras en vivo de YouTube. Toca un lugar y míralo tal como está ahora.',
    f1t: 'Toca y reproduce', f1d: 'Toca un punto del globo o elige un lugar emblemático de la lista: el vídeo en vivo o la imagen más reciente se abre al instante.',
    f2t: 'De monumentos a calles', f2d: 'La Torre Eiffel, el monte Fuji, los lugares más visitados de cada país y cámaras de tráfico urbano, todo en un sitio.',
    f3t: 'Sugiere un lugar', f3d: 'Dinos qué lugar quieres ver. Lo revisamos, buscamos cámaras públicas, las añadimos al mapa y te avisamos.',
    ctaT: 'Regístrate gratis y empieza', ctaD: 'Un toque con una cuenta que ya usas: te registras, inicias sesión y se abre el mapa.',
    cont: 'Continuar con {p}', welcome: 'Hola de nuevo, {n}', open: 'Abrir el mapa', logout: 'Cerrar sesión',
    mapLang: 'Por ahora, la pantalla del mapa solo está en coreano.', privacyNote: 'Solo recibimos tu nombre, correo y foto de perfil; nunca se venden ni se usan para otros fines.',
    agree: 'Al continuar aceptas los {terms} y la {privacy}.', terms: 'Términos de uso', privacy: 'Política de privacidad',
    noProv: 'Estamos preparando el inicio de sesión. Vuelve pronto.', loginErr: 'No se completó el inicio de sesión. Inténtalo de nuevo.',
    loading: 'Cargando…', safe: 'Solo cámaras que ya son públicas. Nada de cámaras privadas ni espacios privados.',
    credit: 'Las imágenes pertenecen a cada proveedor.', lang: 'Idioma', back: 'Volver al inicio',
  },
  fr: {
    title: 'Les caméras publiques du monde sur un seul globe',
    sub: "Plus de 130 000 webcams routières, touristiques et urbaines, ainsi que des caméras YouTube en direct. Touchez un lieu et voyez-le tel qu'il est maintenant.",
    f1t: 'Touchez pour lire', f1d: "Touchez un point du globe ou choisissez un monument dans la liste : la vidéo en direct ou la dernière image s'ouvre aussitôt.",
    f2t: 'Des monuments aux rues', f2d: 'La tour Eiffel, le mont Fuji, les lieux phares de chaque pays et les caméras de circulation, au même endroit.',
    f3t: 'Proposez un lieu', f3d: 'Dites-nous ce que vous aimeriez voir. Nous vérifions, cherchons des caméras publiques, les ajoutons à la carte et vous prévenons.',
    ctaT: 'Inscrivez-vous gratuitement', ctaD: "Un seul geste avec un compte que vous utilisez déjà : inscription, connexion, et la carte s'ouvre.",
    cont: 'Continuer avec {p}', welcome: 'Bon retour, {n}', open: 'Ouvrir la carte', logout: 'Se déconnecter',
    mapLang: 'Pour l\'instant, l\'écran de la carte est uniquement en coréen.', privacyNote: 'Nous ne recevons que votre nom, votre e-mail et votre photo de profil — jamais vendus ni utilisés ailleurs.',
    agree: 'En continuant, vous acceptez les {terms} et la {privacy}.', terms: "conditions d'utilisation", privacy: 'politique de confidentialité',
    noProv: 'La connexion est en cours de préparation. Revenez bientôt.', loginErr: "La connexion n'a pas abouti. Veuillez réessayer.",
    loading: 'Chargement…', safe: 'Uniquement des caméras déjà publiques. Aucune caméra privée ni espace privé.',
    credit: 'Les images appartiennent à chaque fournisseur.', lang: 'Langue', back: "Retour à l'accueil",
  },
  de: {
    title: 'Die öffentlichen Kameras der Welt auf einem Globus',
    sub: 'Über 130.000 Verkehrs-, Tourismus- und Stadt-Webcams sowie YouTube-Livecams. Tippen Sie auf einen Ort und sehen Sie ihn so, wie er gerade ist.',
    f1t: 'Antippen und abspielen', f1d: 'Tippen Sie auf einen Punkt oder wählen Sie ein Wahrzeichen aus der Liste – Livevideo oder aktuelles Bild öffnet sich sofort.',
    f2t: 'Von Wahrzeichen bis zur Straße', f2d: 'Eiffelturm, Fuji, die wichtigsten Sehenswürdigkeiten jedes Landes und städtische Verkehrskameras an einem Ort.',
    f3t: 'Ort vorschlagen', f3d: 'Sagen Sie uns, was Sie sehen möchten. Wir prüfen, suchen öffentliche Kameras, fügen sie der Karte hinzu und melden uns.',
    ctaT: 'Kostenlos registrieren', ctaD: 'Ein Tipp mit einem Konto, das Sie schon nutzen – registriert, angemeldet, und die Karte öffnet sich.',
    cont: 'Weiter mit {p}', welcome: 'Willkommen zurück, {n}', open: 'Karte öffnen', logout: 'Abmelden',
    mapLang: 'Die Kartenansicht ist derzeit nur auf Koreanisch verfügbar.', privacyNote: 'Wir erhalten nur Name, E-Mail und Profilbild – nie verkauft oder anderweitig verwendet.',
    agree: 'Mit dem Fortfahren stimmen Sie den {terms} und der {privacy} zu.', terms: 'Nutzungsbedingungen', privacy: 'Datenschutzerklärung',
    noProv: 'Die Anmeldung wird gerade eingerichtet. Bitte später wiederkommen.', loginErr: 'Die Anmeldung wurde nicht abgeschlossen. Bitte erneut versuchen.',
    loading: 'Wird geladen…', safe: 'Nur bereits öffentliche Kameras. Keine privaten Kameras oder privaten Räume.',
    credit: 'Die Bilder gehören dem jeweiligen Anbieter.', lang: 'Sprache', back: 'Zur Startseite',
  },
  pt: {
    title: 'As câmeras públicas do mundo em um só globo',
    sub: 'Mais de 130 mil câmeras de trânsito, turismo e cidades, além de câmeras ao vivo do YouTube. Toque em um lugar e veja como ele está agora.',
    f1t: 'Toque para assistir', f1d: 'Toque em um ponto do globo ou escolha um ponto turístico na lista — o vídeo ao vivo ou a imagem mais recente abre na hora.',
    f2t: 'De monumentos a ruas', f2d: 'Torre Eiffel, monte Fuji, os principais pontos de cada país e câmeras de trânsito, tudo em um só lugar.',
    f3t: 'Sugira um lugar', f3d: 'Conte o que você quer ver. Analisamos, procuramos câmeras públicas, adicionamos ao mapa e avisamos você.',
    ctaT: 'Cadastre-se grátis', ctaD: 'Um toque com uma conta que você já usa: cadastro, login e o mapa se abre.',
    cont: 'Continuar com {p}', welcome: 'Bem-vindo de volta, {n}', open: 'Abrir o mapa', logout: 'Sair',
    mapLang: 'No momento, a tela do mapa está apenas em coreano.', privacyNote: 'Recebemos apenas nome, e-mail e foto de perfil — nunca vendidos nem usados para outros fins.',
    agree: 'Ao continuar, você concorda com os {terms} e a {privacy}.', terms: 'Termos de Uso', privacy: 'Política de Privacidade',
    noProv: 'O login está sendo preparado. Volte em breve.', loginErr: 'O login não foi concluído. Tente novamente.',
    loading: 'Carregando…', safe: 'Somente câmeras já públicas. Nada de câmeras privadas ou espaços privados.',
    credit: 'As imagens pertencem a cada fornecedor.', lang: 'Idioma', back: 'Voltar ao início',
  },
  vi: {
    title: 'Camera công cộng khắp thế giới trên một quả địa cầu',
    sub: 'Hơn 130.000 camera giao thông, du lịch, thành phố và camera trực tiếp trên YouTube. Chạm vào một nơi để xem nơi đó ngay lúc này.',
    f1t: 'Chạm là phát', f1d: 'Chạm vào một điểm trên quả địa cầu hoặc chọn địa danh trong danh sách — video trực tiếp hoặc ảnh mới nhất mở ngay.',
    f2t: 'Từ địa danh đến đường phố', f2d: 'Tháp Eiffel, núi Phú Sĩ, điểm đến nổi bật của từng nước và camera giao thông đô thị ở cùng một nơi.',
    f3t: 'Đề xuất một địa điểm', f3d: 'Hãy cho chúng tôi biết nơi bạn muốn xem. Chúng tôi xem xét, tìm camera công khai, thêm vào bản đồ và báo cho bạn.',
    ctaT: 'Đăng ký miễn phí để bắt đầu', ctaD: 'Một lần chạm bằng tài khoản bạn đang dùng: đăng ký, đăng nhập và bản đồ mở ra.',
    cont: 'Tiếp tục với {p}', welcome: 'Chào mừng trở lại, {n}', open: 'Mở bản đồ', logout: 'Đăng xuất',
    mapLang: 'Hiện màn hình bản đồ chỉ có tiếng Hàn.', privacyNote: 'Chúng tôi chỉ nhận tên, email và ảnh đại diện — không bao giờ bán hay dùng vào việc khác.',
    agree: 'Khi tiếp tục, bạn đồng ý với {terms} và {privacy}.', terms: 'Điều khoản sử dụng', privacy: 'Chính sách quyền riêng tư',
    noProv: 'Tính năng đăng nhập đang được chuẩn bị. Vui lòng quay lại sau.', loginErr: 'Chưa đăng nhập được. Vui lòng thử lại.',
    loading: 'Đang tải…', safe: 'Chỉ dùng camera đã công khai. Không có camera cá nhân hay không gian riêng tư.',
    credit: 'Hình ảnh camera thuộc về từng nhà cung cấp.', lang: 'Ngôn ngữ', back: 'Về trang chủ',
  },
};
window.gvLang = function () {
  const q = new URLSearchParams(location.search).get('lang');
  const saved = (() => { try { return localStorage.getItem('gv.lang'); } catch { return null; } })();
  const want = [q, saved, ...(navigator.languages || [navigator.language])].filter(Boolean);
  const codes = window.GV_LANGS.map((l) => l[0]);
  for (const w of want) {
    if (codes.includes(w)) return w;
    const lw = w.toLowerCase();
    if (lw.startsWith('zh')) return /tw|hk|mo|hant/.test(lw) ? 'zh-TW' : 'zh-CN';
    const base = lw.split('-')[0];
    if (codes.includes(base)) return base;
  }
  return 'en';
};
window.gvT = function (lang, k, vars) {
  const s = (window.GV_I18N[lang] || {})[k] ?? window.GV_I18N.en[k] ?? window.GV_I18N.ko[k] ?? k;
  return vars ? s.replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '') : s;
};
