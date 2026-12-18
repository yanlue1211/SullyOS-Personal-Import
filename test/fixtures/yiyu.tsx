import { smokeTest } from "../../features/yiyu/smokeTest";
import YiyuNotice from "../../components/os/YiyuNotice";
import { perform } from "../../features/yiyu/activities";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { OSPreviewProvider } from "../../context/OSContext";
import YiyuApp from "../../apps/YiyuApp";
import { DB } from "../../utils/db";
import * as S from "../../features/yiyu/storage";
import { defaultDesign } from "../../features/yiyu/schema";
const characters = [
  {
    id: "yiyu-a",
    name: "测试角色一个长名字",
    avatar: "",
    systemPrompt: "合成测试人设",
    memories: [],
  },
  {
    id: "yiyu-b",
    name: "另一个角色",
    avatar: "",
    systemPrompt: "合成测试人设",
    memories: [],
  },
];
function Fixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void (async () => {
      for (const c of characters) await DB.saveCharacter(c as any);
      const v = await S.getSpace("yiyu-a");
      if (!v.space) {
        await S.connect("yiyu-a");
        const d = await S.saveDraft("yiyu-a", {
          ...defaultDesign,
          css:defaultDesign.css+'\n#items button{font-family:'+(location.search==='?pen'?'YiyuFinePen,YiyuLongCang':location.search==='?yozai'?'YiyuYozai,YiyuCasual':'YiyuHandwritten,YiyuCasual')+',system-ui,sans-serif}',
          name: "一个很长很长的空间名称用于测试换行",
          description: "这是一段较长的空间介绍。".repeat(12),
        });
        await S.publish("yiyu-a", 1, d.at);
        for (let i = 0; i < 45; i++)
          await S.leave("yiyu-a", {
            type: "text",
            text: "第" + i + "件合成日常",
            requestId: String(i),
          });
      }
      (window as any).yiyuQA = {
        S,
        DB,
        perform,
        smokeTest,
        defaultDesign,
        ready: true,
      };
      setReady(true);
    })();
  }, []);
  return ready ? (
    <OSPreviewProvider
      value={
        {
          characters,
          closeApp: () => {},
          apiConfig: { baseUrl: location.search==="?staged"?"https://design.yiyu.invalid/v1":"", apiKey: location.search==="?staged"?"fixture-only":"", model: location.search==="?staged"?"fixture-design":"",visionApi:{enabled:true,baseUrl:"https://vision.yiyu.invalid/v1",apiKey:"fixture-only",model:"fixture-vision"} },
          apiPresets: [],
          updateApiConfig: () => {},
          userProfile: { name: "测试用户" },
          groups: [],
          realtimeConfig: {},
        } as any
      }
    >
      <YiyuApp />
      <YiyuNotice />
    </OSPreviewProvider>
  ) : (
    <p>准备合成空间</p>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
