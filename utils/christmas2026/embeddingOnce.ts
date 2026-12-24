import type { EmbeddingConfig } from '../memoryPalace/types';
import { waitForPalaceRequest } from '../memoryPalace/maintenanceMode';
export function getEmbeddingConfig(charEmbeddingConfig?: any): EmbeddingConfig | null {
    try {
        const raw = localStorage.getItem('os_memory_palace_config');
        if (raw) {
            const global = JSON.parse(raw);
            if (global.embedding?.baseUrl && global.embedding?.apiKey) {
                return global.embedding as EmbeddingConfig;
            }
        }
    } catch {}
    // 回退到角色级别（兼容旧数据）
    if (charEmbeddingConfig?.baseUrl && charEmbeddingConfig?.apiKey) {
        return charEmbeddingConfig as EmbeddingConfig;
    }
    return null;
}


const modelSupportsDimensions=(model:string)=>/qwen3?-?embedding/i.test(model);
function embeddingRequest(input: string[], config: EmbeddingConfig) {
    // 自动修正常见 URL 错误
    let baseUrl = config.baseUrl.replace(/\/+$/, '');
    baseUrl = baseUrl.replace('ai.siliconflow.cn', 'api.siliconflow.cn');
    const url = `${baseUrl}/embeddings`;

    const body: Record<string, unknown> = {
        model: config.model,
        input,
        encoding_format: 'float',
    };
    // 仅在模型支持时才发送 dimensions，否则 bge 等固定维度模型会报 500
    if (modelSupportsDimensions(config.model) && config.dimensions) {
        body.dimensions = config.dimensions;
    }
    return { url, body, headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`,
    } };
}

/** 短查询只发一次，不执行批量降级、重试或正文诊断。错误页可能回显查询词。 */
export async function embedQueriesOnce(
    input: string[], config: EmbeddingConfig, signal: AbortSignal, canSend:()=>boolean=()=>true,
): Promise<Float32Array[]> {
    const cancelled = () => new DOMException('已取消向量查询', 'AbortError');
    if (signal.aborted) throw cancelled();
    if (!Array.isArray(input) || input.length < 1 || input.length > 3
        || Array.from(input).some(q => typeof q !== 'string' || !q.trim() || q.length > 64)) {
        throw new Error('向量查询需要 1–3 条不超过 64 字的短句');
    }
    const { url, body, headers } = embeddingRequest([...input], config);
    const count = input.length;
    let response: Response;
    try {
        await waitForPalaceRequest(signal);
        if (signal.aborted || !canSend()) throw cancelled();
        response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify(body), signal,
            __sullyHandlesFailure: true,
        } as RequestInit);
    } catch {
        if (signal.aborted || !canSend()) throw cancelled();
        throw new Error('向量查询未完成');
    }
    if (signal.aborted) throw cancelled();
    if (!response.ok) throw new Error(`向量查询失败 (HTTP ${response.status})`);
    const result = await response.json().catch(() => null);
    if (signal.aborted) throw cancelled();
    const invalid = new Error('向量查询返回格式异常');
    if (!Array.isArray(result?.data) || result.data.length !== count) throw invalid;
    const vectors: Float32Array[] = [];
    let dimensions = body.dimensions;
    for (const row of result.data) {
        const index = row?.index, values = row?.embedding;
        if (!Number.isInteger(index) || index < 0 || index >= count || vectors[index]
            || !Array.isArray(values) || !values.length || !values.every(Number.isFinite)) throw invalid;
        dimensions ??= values.length;
        if (values.length !== dimensions) throw invalid;
        const vector = new Float32Array(values);
        if (!vector.every(Number.isFinite) || !vector.some(v => v !== 0)) throw invalid;
        vectors[index] = vector;
    }
    return vectors;
}
