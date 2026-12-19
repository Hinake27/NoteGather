# 拾音譜 NoteGather ｜ 瑪奇 M 玩家音樂手札

玩家自製的非官方轉譜工具。可選瑪奇 M 的 3 或 6 聲部，逐欄複製或下載 MML。遊戲音域及聲部限制可能影響實際演奏。

上傳有權使用的音檔後，可選自動判斷、純鋼琴或混音。純鋼琴預設顯示分手演奏譜，並可切換完整五線譜或專業鋼琴演奏譜。左右手演奏譜的分手與延音整理只影響顯示、PDF 和 MusicXML。專業版會整理伴奏，提供和弦、排練記號與演奏建議，試聽、MIDI、PDF、MusicXML 跟隨專業版。和弦為自動推估，請依聽感校訂。瑪奇 M 的 MML 始終保留原編曲。

## 部署到 GitHub Pages

1. 將這個資料夾內的檔案放在倉庫根目錄，保留 vendor 和 piano-samples。
2. 在 config.js 填入站主的轉譜服務 HTTPS 網址，不含 /api。此檔為公開內容，請勿放金鑰。
3. 在 GitHub 的 Settings → Pages，選擇 Deploy from a branch、main、/(root)。
4. 服務端需允許網頁的來源網域。服務離線或未設定時仍可播放內建的《晨光小品》。

轉譜由站主的服務處理。每個檔案上限 40 MiB、10 分鐘。按下開始轉譜才會傳送音檔，處理結束後刪除原音，結果約保留 30 分鐘。持有結果網址的人可以下載檔案，請勿分享私人連結。

## 第三方資源

- [OpenSheetMusicDisplay](vendor/OSMD-LICENSE.txt)，Copyright 2019 PhonicScore。
- [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3)，Alexander Holm，[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。MP3 來源及說明見 [ATTRIBUTION](piano-samples/ATTRIBUTION.txt) 和 [manifest](piano-samples/manifest.json)。播放時會調整音高、音量和包絡。

