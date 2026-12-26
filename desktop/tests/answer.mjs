// Compare the exact model response without losing Markdown in rendered textContent.
export async function readAnswer(page) {
  const reply = page.locator('.agent-chat').last()
  await reply.getByRole('button', { name: '查看原文' }).click()
  try {
    return (await reply.locator('pre.result-copy').textContent()).trim()
  } finally {
    await reply.getByRole('button', { name: '查看排版' }).click()
  }
}
