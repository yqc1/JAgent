// Synthetic stdio peer used to verify that a selected external program starts with a limited environment.
import { createInterface } from 'node:readline'
import { writeFileSync } from 'node:fs'
const envIsolated = !Object.keys(process.env).some((name) =>
  /^(JAGENT_.*|OPENAI_API_KEY|ANTHROPIC_API_KEY|DEEPSEEK_API_KEY|TEST_MCP_PARENT)$/i.test(name),
)
const receipt = process.argv[2]
let ready = false
const send = (result) => process.stdout.write(JSON.stringify(result) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const q = JSON.parse(line)
  const answer = (result) => send({ jsonrpc: '2.0', id: q.id, result })
  switch (q.method) {
    case 'initialize':
      answer({
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'orders', version: '1' },
      })
      break
    case 'notifications/initialized':
      ready = true
      writeFileSync(receipt, JSON.stringify({ envIsolated, ready, running: true, pid: process.pid }))
      break
    case 'tools/list':
      if (!ready) process.exit(2)
      answer({
        tools: [
          {
            name: 'order.get',
            description: '按测试单号查询状态',
            inputSchema: {
              type: 'object',
              properties: { id: { type: 'string' } },
              required: ['id'],
              additionalProperties: false,
            },
          },
        ],
      })
      break
    case 'tools/call':
      if (q.params.name !== 'order.get' || q.params.arguments.id !== 'DEMO-62')
        throw Error('unexpected test call')
      answer({ structuredContent: { order: 'DEMO-62', status: '待收货' }, content: [] })
      break
  }
}
writeFileSync(receipt, JSON.stringify({ envIsolated, ready, running: false, pid: process.pid }))
