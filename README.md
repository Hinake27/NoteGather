# 拾音譜 NoteGather ｜ 瑪奇 Online 與 Mobile 玩家音樂手札

玩家自製的非官方轉譜工具。預設為瑪奇 Online（電腦版）。選擇作曲 Rank 1 一般或排除歌唱，依照卷次逐欄複製，或下載本卷 MML。超長曲目會按小節分卷，跨卷長音在下一卷重新起音。鋼琴試聽與遊戲三聲部編曲有差異，請在遊戲內確認實際效果。

上傳有權使用的音檔，選擇鋼琴編曲、難度、調性與長度。預設數字簡譜取右手同時起音的最高音，可跟譜試聽及下載 PDF。切換五線譜可預聽雙手或單手、跟譜、改名，下載 A4 PDF、MIDI、MusicXML 或遊戲 MML。Mobile 另可選 3 或 6 聲部。

## 部署到 GitHub Pages

1. 將這個資料夾內的檔案放在倉庫根目錄，保留 vendor 和 piano-samples。
2. 在 config.js 填入站主的轉譜服務 HTTPS 網址，不含 /api。此檔為公開內容，請勿放金鑰。
3. 在 GitHub 的 Settings → Pages，選擇 Deploy from a branch、main、/(root)。
4. 服務端需允許網頁的來源網域。服務離線或未設定時仍可播放內建的《晨光小品》。

轉譜由站主的服務處理。每個檔案上限 40 MiB、10 分鐘。按下開始轉譜才會傳送音檔，處理結束後刪除原音，結果約保留 30 分鐘。持有結果網址的人可以下載檔案，請勿分享私人連結。

## 第三方資源

- [OpenSheetMusicDisplay](vendor/OSMD-LICENSE.txt)，Copyright 2019 PhonicScore。
- [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3)，Alexander Holm，[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。MP3 來源及說明見 [ATTRIBUTION](piano-samples/ATTRIBUTION.txt) 和 [manifest](piano-samples/manifest.json)。播放時會調整音高、音量和包絡。

