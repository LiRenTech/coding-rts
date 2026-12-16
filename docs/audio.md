# 音效素材与处理

所有声音均来自以下五组标注为 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 的素材。运行时只加载随项目分发的 MP3，不请求原站，也不使用振荡器合成音效。

| 来源与作者 | 原文件 | 游戏内用途与文件 |
| --- | --- | --- |
| Kenney Vleugels · [51 UI sound effects](https://opengameart.org/content/51-ui-sound-effects-buttons-switches-and-clicks) | switch27.wav、click1.wav、switch12.wav、switch2.wav | 开局 start、下令 order、开音 toggle、加入生产队列时的按钮声 build |
| Brian MacIntosh · [Mechanical Sounds](https://opengameart.org/content/mechanical-sounds) | clank1.wav、mechanical2.wav | 开始建造的机械卡合声 buildStart、单位出厂的机械滑动声 ready；两者重新混音为建筑落成声 construction |
| Brian MacIntosh · [Metal Impact Sounds](https://opengameart.org/content/metal-impact-sounds) | thud2.wav、bing1.wav | 分别与上面的机械录音混合，为开工增加低沉的落位声，为出厂和落成增加清亮的金属尾音 |
| rubberduck · [25 CC0 bang / firework SFX](https://opengameart.org/content/25-cc0-bang-firework-sfx) | shot_01.ogg、shot_03.ogg、bang_01.ogg、bang_06.ogg | 用烟花爆响录音表现交战 hit-a / hit-b 和摧毁 burst-a / burst-b |
| nicola_ariutti · [brass_bell_01_take9](https://freesound.org/people/nicola_ariutti/sounds/331674/) | 331674_1433145-hq.mp3 前段 | 结算铜铃 end |

## 后期与播放

用 FFmpeg 裁剪、淡入淡出，混为单声道，去除 50 Hz 以下与 14 kHz 以上的频段。动态压缩后按响度调整增益并限制峰值，编码为 32 kHz、80 kbps MP3。12 个文件共 90,900 字节。使用 FFmpeg loudnorm 复测解码后的整段音频，短于 0.5 秒的片段在测量时补静音至 0.5 秒，便于比较短促的按钮声。整体响度介于 −25.45 和 −24.99 LUFS，最高真峰值为 −3.34 dBTP。

buildStart 原样保留之前的落成录音。新的 construction 使用其前 0.40 秒，叠加延迟 260 毫秒、升调约两个半音的 ready 金属尾音，形成更长的完成提示；重新限制频段、淡入淡出并归一化，复测响度为 −25.42 LUFS。

```sh
for file in public/audio/*.mp3; do
  ffmpeg -hide_banner -i "$file" -af 'apad=whole_dur=0.50,loudnorm=I=-25:TP=-2:LRA=7:print_format=json' -f null -
done
```

浏览器解码后会为录音加上平滑的起音和渐弱的尾音，并混入少量经低通滤波和延迟处理的原声，处理结果只缓存一次。播放时轻微随机调整音高和增益。交战与摧毁各有两个轮换样本，音高变化分别限制在 ±85 和 ±65 音分内（100 音分为一个半音）。

同一批交战和摧毁事件可以重叠播放。两类声音分别限制密度，优先保留近处和不同方位的声音，同类声音彼此稍微错开。最多保留 16 个活跃声源，超出时低优先级的声音会在 45 毫秒内淡出。总线使用动态压缩，右上角静音会在 25 毫秒内淡出。

工地放置成功时播放一次开工声。建造单位赶路、加入或恢复施工时不会重复播放。进度条填满时播放一次独立的落成声。放置失败不播放开工声，施工中被摧毁不播放落成声。工厂接收生产指令时保留轻微的按钮声，等新单位实际出现时再播放出厂声。开局预置的建筑和单位不触发开工或完成音。暂停时同一帧内的多次建造按事件编号分别播放。

手动参战时，自己的开工、落成和出厂提示保留最低音量，移开镜头后仍能听到。AI 的这些提示随距离衰减，观战时对所有玩家采用相同规则。多个建筑同时开工或多个工厂同时完成生产时，声音会略微错开并降低音量。

右上角的滑杆控制压缩器之后的总音量，100% 保持原有响度。音量变化会平滑应用到正在播放的声音。音量调到 0% 或点击扬声器会静音，再次点击扬声器恢复上次的非零音量。音量和静音状态保存在当前浏览器中。

左右声道随声源相对视野中心的水平位置变化，越远的交战声越轻，高频也越弱。镜头移动和缩放时，已在播放的尾音也会平滑跟随。下令和建造的反馈保留最低音量，开局、开音和结算提示始终居中。
