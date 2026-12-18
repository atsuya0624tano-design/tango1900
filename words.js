// ============================================================
//  単語リスト（サンプル）
//  ※自分のリストは、アプリの「設定 → 単語リスト → 読み込む」に貼るのがおすすめです。
//    （その端末の中だけに保存され、GitHub には入りません）
// ============================================================
//  1行に1語。[番号, "英単語", "意味"] の形で書きます。
//  ・意味の書き方（テストの採点に使います）
//      ；  …意味の区切り。どれか1つを完全に打てば正解
//      ～を …助詞まで一致しないと不正解（「～」は打たなくてもOK）
//      （を）…あってもなくても正解
//      調査［探究］する …「調査する」「探究する」どちらも正解
//  ・番号は1から順番に。途中が抜けていても動きます。
//
//  下の10語は動作確認用のサンプルです。自分のリストに置きかえてください。
// ============================================================
window.WORDS = [
  [1, "produce", "～を生産する；～を生み出す"],
  [2, "involve", "～を含む；～を伴う"],
  [3, "describe", "～を描写する；～を説明する"],
  [4, "found", "～を設立する"],
  [5, "common", "よくある；共通の"],
  [6, "despite", "～にもかかわらず"],
  [7, "refer", "（～に）言及する；参照する"],
  [8, "conduct", "～を行う；行動"],
  [9, "estimate", "～を見積もる［推定する］"],
  [10, "typical", "典型的な"],
];

// 最初から苦手単語帳に入れておく単語（英単語だけ。リストにない単語は無視されます）
window.WEAK_START = [
  "produce","involve","describe","found","public","common","likely","particular","political","despite",
  "wonder","refer","express","prepare","supply","treat","determine","communicate","decline","industry",
  "figure","decade","impact","resource","site","current","instance","significant","financial","potential",
  "necessary","eventually","identify","maintain","survey","conduct","attempt","associate","reveal","estimate",
  "define","remove","assume","colleague","conflict","struggle","consequence","track","ancestor","ideal",
  "universal","efficient","entire","obvious","ordinary","previous","false","extreme","whereas","predict",
  "examine","emerge","engage","shift","adopt","acquire","consume","expand","evolve","convince",
  "recall","preserve","warn","address","organize","operate","participate","surround","bore","combine",
  "extend","appreciate","principle","personality","authority","fossil","conscious","capable","accurate","fundamental",
  "artificial","constant","nuclear","rural","severe","typical"
];

// アプリの名前（ホーム画面に追加したときの名前は manifest.webmanifest でも変えられます）
window.APP_NAME = "単語1900";
