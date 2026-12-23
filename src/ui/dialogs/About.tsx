import { tr } from '../../i18n'
import { Icon } from '../icons'
import { Buttons } from '../widgets'
import { closeTop } from './common'

export function AboutBody() {
  return (
    <>
      <div className="msgbox">
        <Icon name="app" size={48} />
        <div>
          <p><b>Retro UTAU</b></p>
          <p>{tr`在瀏覽器裡執行的 UTAU 風格歌聲編輯器。`}</p>
          <p>{tr`作者：${'Chiaki.C'}`}</p>
          <p>GitHub: <a href="https://github.com/chiakich/retro-utau-web" target="_blank" rel="noreferrer">chiakich/retro-utau-web</a></p>
          <p>{tr`合成引擎`}: <a href="https://github.com/chiakich/retro-utau-resampler" target="_blank" rel="noreferrer">retrores</a> (WebAssembly)</p>
          <p>{tr`介面`}: <a href="https://jdan.github.io/98.css/" target="_blank" rel="noreferrer">98.css</a></p>
          <p>{tr`字型`}: <a href="https://github.com/ACh-K/Cubic-11" target="_blank" rel="noreferrer">{tr`俐方體11號`}</a>, Cascadia Mono, Fusion Pixel (SIL OFL)</p>
          {import.meta.env.PROD && <p><a href={`${import.meta.env.BASE_URL}licenses/NOTICES.txt`} target="_blank" rel="noreferrer">{tr`授權聲明`}</a></p>}
          <p>{tr`內建音源`}: Vocal: <a href="https://chiaki.ch/character/chiaki" target="_blank" rel="noreferrer">Chiaki</a> ({tr`UTAU 版`} v1.2, {tr`插畫`}: shONe) — <a href="https://chiaki.ch/character/chiaki#chiaki-terms" target="_blank" rel="noreferrer">{tr`使用規約`}</a></p>
          <p>{tr`與 UTAU 及其作者飴屋／菖蒲沒有關係。`}</p>
        </div>
      </div>
      <Buttons><button className="default" onClick={closeTop}>{tr`確定`}</button></Buttons>
    </>
  )
}

const HELP: [string, [string, string][]][] = [
  [tr`編輯音符`, [
    [tr`鉛筆：點空白處`, tr`放一個音符，往右拖可以拉長`], [tr`拖曳音符`, tr`移動時間與音高（按住 Alt 不貼齊格線）`], [tr`拖曳右緣`, tr`改變長度`],
    [tr`雙擊／Enter`, tr`改歌詞，Tab 跳下一個`], [tr`右鍵`, tr`音符選單`], [tr`拖曳小節尺`, tr`選取一段範圍`], [tr`選取工具：拖曳空白處`, tr`框選`],
  ]],
  [tr`觸控`, [[tr`單指拖曳空白處`, tr`選取工具：捲動；鉛筆：放音符`], [tr`兩指拖曳／開合`, tr`捲動／縮放`], [tr`點兩下音符`, tr`改歌詞`], [tr`長按`, tr`開啟選單`]]],
  [tr`伴奏音軌`, [[tr`拖曳下方波形`, tr`調整伴奏開始的時間`], [tr`右鍵波形`, tr`靜音或移除`]]],
  [tr`音高工具`, [[tr`雙擊音符`, tr`加上音高曲線或控制點`], [tr`拖曳控制點`, tr`改變時間與高度`], [tr`右鍵控制點`, tr`改曲線形狀或刪除`], [tr`關掉 Mode2 後拖曳`, tr`手繪 Mode1 音高曲線，按住 Shift 畫直線`]]],
  [tr`鍵盤`, [
    [tr`空白鍵`, tr`播放選取範圍；沒選就播全曲`], [tr`Shift+空白鍵`, tr`從選取處播到最後`], ['↑ ↓', tr`移半音（加 Shift 移八度）`], ['← →', tr`選前後的音符`],
    ['Del', tr`刪除，後面的音符往前補`], ['Shift+Del', tr`改成休止符，時間不變`], ['1 / 2 / 3', tr`選取／鉛筆／音高工具`], ['F5 / F6 / F7', tr`播放／暫停／停止`], ['F3 / F4', tr`找下一個歌詞／顯示音高線`], ['F8', tr`重播上次的聲音`],
  ]],
  [tr`和原版相同的習慣`, [
    [tr`歌詞 R`, tr`休止符`], [tr`歌詞開頭加 ?`, tr`不套用 prefix.map`], ['P2P3／P1P4', tr`讓重疊的音符交叉淡化；沒按的話重疊處會變大聲`], [tr`紅字灰底`, tr`音源裡找不到這個歌詞`],
  ]],
]

export function HelpBody() {
  return (
    <div className="help sunken-panel">
      {HELP.map(([title, rows]) => (
        <section key={title}><h4>{title}</h4><dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
      ))}
    </div>
  )
}
