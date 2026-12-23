# 3D Snake Battle

**[Play in your browser · 在线游玩](https://drbillwang.github.io/3D-Snake-Battle/)**

Race 10–20 computer-controlled snakes in a neon space arena. Use a phone, tablet or desktop browser with WebGL 2.

## Quick start

Open the game link above. Select **English** or **中文** at the top right of the main menu. Your choice stays active across rounds. Reloading the page restores English.

- **Phone or tablet** — Rotate to landscape and tap **Play**. Slide the left stick sideways to steer. Push farther to turn faster and release to straighten out. Tap the lightning button on the right to dash or hold it to boost. Both thumbs can work together. Rotating to portrait pauses the round. Turn back and tap **Resume** when ready.
- **Computer** — Press Enter to play. Steer with A/D or ←/→. Tap Shift or Space to dash, or hold to keep boosting. The keyboard works independently of window size.
- **Sound** — Tap Play to start the soundtrack and effects. If the speaker turns yellow after an interruption, tap it to retry. The music note toggles the soundtrack separately.

- **Score Rush** is the default. Race for the highest score in 3 minutes. All points double in the last 30 seconds. Watch the clock, rank and gap to first place. More KOs break a points tie. Choose **Play again** or press Enter for another round.
- **Endless** has no timer. Keep growing and collecting points until you choose to leave. Each mode tracks its own best score until you reload or close the page.

Your snake moves automatically. Each round starts with 10–20 randomly placed rivals. The counter below the map shows how many are in play out of the total for this round. Follow the first seven orbs, then watch for a rival marked **CUT-OFF**. Get ahead of it and make it hit your tail, then circle back for the orbs it drops.

- Each orb adds one segment and 10 points. Collect orbs within 1.25 seconds of each other for 25 bonus points every five pickups.
- A near miss earns 50 points and a knockout earns 100. Both reset the 2.5-second dash cooldown.
- You have unlimited lives. Hit your own body, another snake or the edge and you’ll respawn with 20 segments after about 1.2 seconds. Your score and KOs carry over. The current streak resets.
- Each segment drops one orb. Gold dots on the map show what’s left to collect. Rivals keep their length and can grab the orbs while you respawn. In a head-on crash, both snakes drop orbs and respawn separately.
- Every round mixes **Runners** who sprint for chains, **Scavengers** who chase crash trails, and **Hunters** who cut off you or other rivals. Nearby name tags show roles.
- Rivals earn the same points for orbs, chains, near misses and knockouts as you do. When a rival crashes it drops up to 72 orbs and usually rejoins after 3 to 5 seconds with 15 to 22 segments. Its name, role, color, score and KOs carry over.
- Press Esc or P to pause, R to start a fresh arena with zero points, N to toggle music, M to mute all audio and F for full screen.

## 中文说明

用手机、平板或电脑浏览器打开[游戏页面](https://drbillwang.github.io/3D-Snake-Battle/)。游戏需要 WebGL 2。

- **手机和平板** — 横屏后点「开始游戏」。左手左右拖动摇杆，推得越远转得越快，松手直行。右手轻点闪电键冲刺，长按持续加速。两手可以同时操作。转到竖屏会自动暂停，转回横屏后点「继续游戏」。
- **电脑** — 按 Enter 开始，用 A/D 或左右方向键转向，点按 Shift 冲刺，长按加速。
- **声音** — 点「开始游戏」启动音乐和音效。如果声音中断后右上角的喇叭变黄，点一下就能重试。音符键可单独开关背景音乐。

主菜单右上角可以选择 **English** 或 **中文**。重开一局会沿用当前语言，刷新页面后恢复英文。

在太空竞技场里和 10～20 条电脑蛇争夺彩球。蛇会自动前进，第三人称镜头从身后跟随。移动和碰撞都发生在同一块圆形平台上。

## 电脑离线启动

1. 保持文件夹完整，在 Finder 里双击 `index.html`，用支持 WebGL 2 的电脑浏览器打开，例如 Chrome 或 Safari。
2. 在标题下选择模式，右下角选择蛇身配色。点击「开始游戏」或按 Enter。
3. 撞毁后会自动重生。想换颜色时，按 Esc 暂停，再点「返回主菜单」。

游戏在本机运行，无需联网、安装依赖或启动服务器。两种模式分别记录最高分，刷新或关闭页面后清零。

## 选择模式

- **限时积分赛（Score Rush，默认）**。每局 3 分钟，屏幕上方显示剩余时间、实时排名和分差。最后 30 秒所有得分翻倍。时间到时按总分排名，同分先比淘汰数，再按场内编号排序。结算页显示前三名、你的成绩和本次打开游戏以来的最高分。点「再来一局」或按 Enter 重玩。只有完成的比赛会计入最高分。
- **无限模式（Endless）**。没有倒计时，可以一直玩。暂停后返回主菜单或重开时，游戏会记录你的得分。

两种模式每局都会随机生成 10～20 条电脑蛇，加上你共 11～21 条。对手的出生点和朝向随机，开场直行路线预留了 3 秒空间。小地图下方显示在场对手数和本局对手总数。比如「18 / 20」表示还有 2 条对手蛇正在等待重生。

每局都会随机分配三种打法。**连吃**会沿着彩球冲刺抢分，**拾荒**会绕路争抢撞毁后掉落的彩球，**猎手**会截击你和其他电脑蛇。同一时间最多一名猎手主动截击你。靠近对手就能看到打法。

对手和你一样靠吃球、连吃、擦身脱险和淘汰得分。撞毁后会留下最多 72 颗彩球，约 3～5 秒后在空旷处以 15～22 节重新入场，名字、打法、颜色、得分和淘汰数保留。

![冲刺躲避截击时的第三人称视角，离线渲染预览，未叠加界面](preview.png)

## 试试在第一次交锋中反超

看准带「截击」标记的蛇。它还在你侧前方时，按住 Shift 抢先穿过它准备横切的位置，争取让它撞上你的蛇身。如果它已经横在你前面，松开加速，顺着彩球岔路转弯脱身。每局截击的方向和时机都会变化。

## 电脑键盘操作

| 按键 | 功能 |
| --- | --- |
| A、D 或 ←、→ | 相对蛇头方向向左、向右转，松开后直行 |
| 点按 Shift 或空格 | 冲刺 0.34 秒，峰值速度 22 m/s，冷却 2.5 秒。看左下角的就绪提示 |
| 按住 Shift 或空格 | 冲刺过后保持 15 m/s，冷却时也能加速。松开后恢复到 10 m/s |
| Esc 或 P | 暂停或继续。切出窗口会自动暂停 |
| R | 重开一局，重置全场和本局得分，重新随机生成对手数量和位置 |
| N | 单独开关背景音乐。近身和加速时节奏会增强 |
| M | 静音或恢复全部声音 |
| F | 进入或退出全屏，取决于浏览器支持情况 |

## 成长与重生

- 每颗彩球增加 1 节蛇身和 10 分。相邻两次进食间隔不超过 1.25 秒时，左上角会累计连吃数，每 5 颗额外加 25 分。
- 贴近对手并安全拉开距离得 50 分。对手的头撞上你的身体，你得 100 分，还能绕回来吃它留下的彩球。电脑蛇会在 3 到 5 秒后重新入场。
- 擦身脱险和淘汰对手都能刷新冲刺。松开加速键再按一次就能触发。加速不消耗长度，冲刺期间更容易捡到身旁的彩球。
- 撞到自己、其他蛇或边界后，约 1.2 秒就会以初始长度 20 节自动重生，次数不限。得分、淘汰数、最长连吃和擦身脱险次数保留，当前连吃清零，冲刺恢复就绪。
- 旧蛇身每节留下一颗彩球，直到被吃掉。倒计时期间，其他蛇保留已有长度，继续移动、吃球和交锋。迎头相撞时双方都会掉落彩球，随后各自重生。
- 小地图跟随朝向旋转，白色箭头代表你，金色圆圈标出正在截击的蛇。金色小点代表你掉落的彩球。沿着金点绕回来，抢在对手前面吃回去。

## 验证

已装 Node.js 的开发环境可在项目目录中运行 `node --test tests/*.test.cjs`。测试直接运行游戏逻辑和镜头运算，用模拟的界面、键盘事件和 Web Audio 环境检查计时、结算、重生、输入和声音调度，无需安装测试包。

在浏览器中可以快速复核以下操作。

1. 开局直行，确认吃完前 7 颗球后长度至少为 27，得分至少为 95。留意对手的截击方向，及时转向。
2. 吃完前 7 颗球后，按住 A 绕圈，试着撞上自己的尾巴。观察倒计时、场上对手和小地图上的金点。重生时确认长度为 20、得分保留，松开 A 后再按下即可转向。
3. 按 Esc 暂停，继续后检查镜头跟随和小地图方向。按 N 关闭音乐，确认收集彩球仍有音效。
4. 按 R 重开，确认得分清零、旧地图的金点消失。尝试点按和长按 Shift，比较初段冲刺和持续加速的速度、视野及声音变化。
5. 限时积分赛剩余 30 秒时，检查右侧的金色 ×2 标志，吃一颗球应增加 20 分。倒计时结束后，按 Enter 应回到全新一局，计时从 3:00 开始。
6. 返回主菜单切换到无限模式，确认场上没有比赛倒计时，撞毁后仍会重生。
