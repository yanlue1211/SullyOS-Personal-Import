import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import {listCloudGenJobs,subscribeCloudGenJobs,cancelCloudGenJob} from '../../utils/cloudGen/registry';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { CLOUD_GEN_PURPOSE_META } from '../../utils/cloudGen/types';
import {
    closeCloudGenSheet,
    getCloudGenSheet,
    setCloudGenHintOff,
    subscribeCloudGenSheet,
    type CloudGenSheetRequest,
} from '../../utils/cloudGen/hint';
import { trackCloudGenHint } from '../../utils/cloudGen/analytics';
import type { ActiveMsg2PushStatus } from '../../utils/activeMsgClient';

/**
 * 这台设备此刻收得到通知没有：和 2.0 设置「通知设置」读的是同一份本机推送状态。
 * 只看本机这一侧（有订阅、权限给了），不为一句文案去问 Worker。
 */
export const isPushDeliverable = (status: Pick<ActiveMsg2PushStatus, 'hasSubscription' | 'permission'>): boolean =>
    status.hasSubscription && status.permission === 'granted';

/** 说明页正文。只有这次会发通知、且这台设备收得到时，才说「会弹出消息通知」。 */
export const cloudGenSheetCopy = (willNotify: boolean, confirmed = true): string =>
    !confirmed ? '后台受理尚未确认，已保留任务记录。请勿重复生成；可以在下方取消或重试取消。' : `这次请求交给了你的主动消息 2.0 后台，已进入后台队列，将随后台调度开始生成。确认受理后可以暂时退出应用。${willNotify ? '生成完毕会弹出消息通知。' : '生成完毕后，回到应用就能看到。'}`;

// 「云端生成」小条点开后的说明页。PhoneShell 上只挂这一份，日程小条和人格模拟、梦境的胶囊都打开它。
const CloudGenSheet: React.FC = () => {
    const [req, setReq] = useState<CloudGenSheetRequest | null>(getCloudGenSheet);
    // null = 还没查完：先按「回到应用就能看到」说，查明收得到再改口，免得许下送不到的通知。
    const [pushOk, setPushOk] = useState<boolean | null>(null);
    const [jobs,setJobs]=useState(listCloudGenJobs);
    const [busy,setBusy]=useState<string|null>(null);
    const [error,setError]=useState('');
    useEffect(()=>subscribeCloudGenJobs(()=>setJobs(listCloudGenJobs())),[]);
    const cancel=async(id:string)=>{
      if(busy)return;setBusy(id);setError('');
      try{await cancelCloudGenJob(id);}catch{setError('后台取消未确认，本机已停止接收结果。可以重试取消。');}
      finally{setBusy(null);}
    };


    useEffect(() => subscribeCloudGenSheet(setReq), []);

    useEffect(() => {
        setPushOk(null);
        if (!req?.notify) return;
        let live = true;
        import('../../utils/activeMsgClient')
            .then(({ ActiveMsgClient }) => ActiveMsgClient.getPushStatus())
            .then((status) => { if (live) setPushOk(isPushDeliverable(status)); })
            .catch(() => { if (live) setPushOk(false); });
        return () => { live = false; };
    }, [req]);

    useLocalBackHandler(() => { closeCloudGenSheet(); return true; }, 120, !!req);

    if (!req) return null;
    const feature = CLOUD_GEN_PURPOSE_META[req.purpose]?.label ?? '';
    return (
        <Modal
            isOpen
            title={`云端生成 · ${feature}`}
            onClose={closeCloudGenSheet}
            footer={<>
                <button
                    type="button"
                    onClick={() => { setCloudGenHintOff(req.purpose, true); trackCloudGenHint(req.purpose, 'mute'); closeCloudGenSheet(); }}
                    className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform"
                >
                    本功能不再提醒
                </button>
                <button
                    type="button"
                    onClick={closeCloudGenSheet}
                    className="flex-1 py-3 bg-slate-800 text-white font-bold rounded-2xl active:scale-95 transition-transform"
                >
                    知道了
                </button>
            </>}
        >
            <p className="text-sm leading-relaxed text-slate-700">{cloudGenSheetCopy(req.notify && pushOk === true, !jobs.some(job=>job.purpose===req.purpose&&job.status==='running'&&!job.acceptedAt))}</p>
            {jobs.filter(job=>job.purpose===req.purpose && (job.status==='running'||job.error?.code==='cancel-unconfirmed')).map(job=>(
              <div key={job.jobId} className="mt-3 rounded-xl border border-slate-200 p-3 text-sm">
                <p>{job.charName} · {job.acceptedAt?'后台已受理，等待生成':'正在确认后台受理状态'}</p>
                {job.error&&<p role="status">{job.error.message}</p>}
                <button type="button" disabled={!!busy} className="mt-2 text-red-600" onClick={()=>void cancel(job.jobId)}>{busy===job.jobId?'正在取消…':'取消这次生成'}</button>
              </div>
            ))}
            {error&&<p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
            <p className="mt-3 text-xs leading-relaxed text-slate-400">不再提醒后，可以在「主动消息 2.0 → 云端生成」里恢复。</p>
        </Modal>
    );
};

export default CloudGenSheet;
