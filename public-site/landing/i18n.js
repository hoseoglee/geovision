// 첫 화면·약관 문구 — 10개 언어. 키가 없으면 영어 → 한국어 순으로 대신 쓴다.
window.GV_LANGS = [
  ['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['vi', 'Tiếng Việt'],
];
window.GV_I18N = {
  ko: {
    title: '전 세계 공개 카메라를 한\u00a0지구본에서',
    sub: '도로청·관광청·도시 웹캠과 유튜브 라이브캠 13만여 대. 보고 싶은 곳을 누르면 지금 그곳 모습이 바로 나옵니다.',
    f1t: '누르면 바로 재생', f1d: '지구본에서 점을 누르거나 목록에서 명소를 고르면 실시간 영상·최신 사진이 그 자리에서 열립니다.',
    f2t: '명소부터 거리까지', f2d: '에펠탑·후지산 같은 랜드마크, 나라별 관광명소, 도시 교통 카메라까지 한곳에 모았습니다.',
    f3t: '보고 싶은 곳을 추천하세요', f3d: '추천한 곳은 검토 뒤 공개 카메라를 찾아 지도에 더합니다. 처리 결과도 알려 드립니다.',
    ctaT: '무료로 가입하고 시작하기', ctaD: '쓰시는 계정으로 한 번 누르면 가입과 로그인이 끝나고 지도가 열립니다.',
    cont: '{p} 계정으로 계속하기', welcome: '{n}님, 다시 오셨네요', open: '지도 열기', logout: '로그아웃',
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
// 2026-12-23 추가 문구 — 한 줄에 10개 언어(순서는 GV_LANGS 와 같음)
Object.entries({
  pvT: ["지금 이곳", "Right now", "いまの様子", "此刻实况", "此刻實況", "Ahora mismo", "En ce moment", "Gerade jetzt", "Agora mesmo", "Ngay lúc này"],
  pvD: ["가입 전에도 볼 수 있는 실시간 영상입니다. 누르면 바로 재생합니다.", "Live video you can watch before signing up. Tap to play.", "登録前でも見られるライブ映像です。タップすると再生します。", "无需注册即可观看的实时画面，点按即可播放。", "無需註冊即可觀看的即時畫面，點一下即可播放。", "Vídeo en directo sin registrarse. Toque para reproducir.", "Vidéo en direct sans inscription. Touchez pour lire.", "Live-Video ohne Anmeldung. Zum Abspielen tippen.", "Vídeo ao vivo sem cadastro. Toque para reproduzir.", "Video trực tiếp xem được trước khi đăng ký. Chạm để phát."],
  startFree: ["무료로 시작", "Start free", "無料で始める", "免费开始", "免費開始", "Empezar gratis", "Commencer", "Kostenlos starten", "Começar grátis", "Bắt đầu miễn phí"],
  pvStop: ["닫기", "Close", "閉じる", "关闭", "關閉", "Cerrar", "Fermer", "Schließen", "Fechar", "Đóng"],
  pvPlay: ["{n} 실시간 영상 재생", "Play live video: {n}", "{n}のライブ映像を再生", "播放{n}实时画面", "播放{n}即時畫面", "Reproducir en directo: {n}", "Lire le direct : {n}", "Live-Video abspielen: {n}", "Reproduzir ao vivo: {n}", "Phát trực tiếp: {n}"],
  pv_gwangan: ["부산 광안대교", "Gwangan Bridge, Busan", "釜山・広安大橋", "釜山广安大桥", "釜山廣安大橋", "Puente Gwangan, Busan", "Pont Gwangan, Busan", "Gwangan-Brücke, Busan", "Ponte Gwangan, Busan", "Cầu Gwangan, Busan"],
  pv_times: ["뉴욕 타임스스퀘어", "Times Square, New York", "ニューヨーク・タイムズスクエア", "纽约时代广场", "紐約時報廣場", "Times Square, Nueva York", "Times Square, New York", "Times Square, New York", "Times Square, Nova York", "Quảng trường Thời đại, New York"],
  pv_fuji: ["후지산", "Mt. Fuji", "富士山", "富士山", "富士山", "Monte Fuji", "Mont Fuji", "Fuji", "Monte Fuji", "Núi Phú Sĩ"],
  pv_niagara: ["나이아가라 폭포", "Niagara Falls", "ナイアガラの滝", "尼亚加拉瀑布", "尼加拉瀑布", "Cataratas del Niágara", "Chutes du Niagara", "Niagarafälle", "Cataratas do Niágara", "Thác Niagara"],
  pv_asakusa: ["도쿄 아사쿠사", "Asakusa, Tokyo", "東京・浅草", "东京浅草", "東京淺草", "Asakusa, Tokio", "Asakusa, Tokyo", "Asakusa, Tokio", "Asakusa, Tóquio", "Asakusa, Tokyo"],
  shared: ["공유받은 카메라가 있습니다. 로그인하면 그 카메라가 바로 열립니다.", "Someone shared a camera with you. Sign in and it opens right away.", "カメラが共有されています。ログインするとすぐに開きます。", "有人向您分享了一个摄像头，登录后会立即打开。", "有人與您分享了一個攝影機，登入後會立即開啟。", "Le han compartido una cámara. Inicie sesión y se abrirá al momento.", "Une caméra a été partagée avec vous. Connectez-vous pour l’ouvrir.", "Eine Kamera wurde mit Ihnen geteilt. Nach der Anmeldung öffnet sie sich sofort.", "Compartilharam uma câmera com você. Entre e ela abrirá na hora.", "Có người chia sẻ camera với bạn. Đăng nhập là mở được ngay."],
  errCancel: ["로그인을 취소했습니다. 다시 하려면 아래에서 계정을 골라 주세요.", "Sign-in was cancelled. Choose an account below to try again.", "ログインをキャンセルしました。もう一度行うには下でアカウントを選んでください。", "已取消登录。如需重试，请在下方选择账号。", "已取消登入。若要重試，請在下方選擇帳號。", "Se canceló el inicio de sesión. Elija una cuenta abajo para reintentar.", "Connexion annulée. Choisissez un compte ci-dessous pour réessayer.", "Anmeldung abgebrochen. Wählen Sie unten ein Konto, um es erneut zu versuchen.", "Login cancelado. Escolha uma conta abaixo para tentar de novo.", "Đã hủy đăng nhập. Chọn tài khoản bên dưới để thử lại."],
  errBlocked: ["이용이 제한된 계정입니다.", "This account has been restricted.", "このアカウントは利用が制限されています。", "该账号已被限制使用。", "此帳號已被限制使用。", "Esta cuenta está restringida.", "Ce compte est restreint.", "Dieses Konto ist gesperrt.", "Esta conta está restrita.", "Tài khoản này đã bị hạn chế."],
  errState: ["로그인 시간이 지났거나 다른 창에서 시작한 로그인입니다. 다시 눌러 주세요.", "The sign-in expired or was started in another window. Please try again.", "ログインの有効時間が過ぎたか、別の画面で始めたログインです。もう一度お試しください。", "登录已超时或在其他窗口开始，请重试。", "登入已逾時或在其他視窗開始，請重試。", "El inicio de sesión caducó o empezó en otra ventana. Inténtelo de nuevo.", "La connexion a expiré ou a commencé dans une autre fenêtre. Réessayez.", "Die Anmeldung ist abgelaufen oder wurde in einem anderen Fenster begonnen. Bitte erneut versuchen.", "O login expirou ou começou em outra janela. Tente de novo.", "Phiên đăng nhập đã hết hạn hoặc bắt đầu ở cửa sổ khác. Vui lòng thử lại."],
  nfT: ["없는 페이지입니다", "Page not found", "ページが見つかりません", "找不到该页面", "找不到此頁面", "Página no encontrada", "Page introuvable", "Seite nicht gefunden", "Página não encontrada", "Không tìm thấy trang"],
  nfD: ["주소가 바뀌었거나 잘못 적혔습니다. 첫 화면에서 다시 시작해 주세요.", "The address may have changed or been mistyped. Please start again from the home page.", "アドレスが変わったか、入力に誤りがあります。最初の画面からやり直してください。", "地址可能已更改或输入有误，请从首页重新开始。", "網址可能已變更或輸入有誤，請從首頁重新開始。", "La dirección cambió o está mal escrita. Vuelva a empezar desde el inicio.", "L’adresse a changé ou est erronée. Recommencez depuis l’accueil.", "Die Adresse wurde geändert oder falsch eingegeben. Bitte starten Sie auf der Startseite.", "O endereço mudou ou foi digitado errado. Comece de novo pela página inicial.", "Địa chỉ đã thay đổi hoặc nhập sai. Vui lòng bắt đầu lại từ trang chủ."],
}).forEach(([k, v]) => window.GV_LANGS.forEach(([c], i) => { window.GV_I18N[c][k] = v[i]; }));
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
