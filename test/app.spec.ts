import { expect, test } from '@playwright/test'

test('shared household on a phone', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.locator('.wallet')).toBeVisible()
  const before = await page.locator('.wallet h2').innerText()
  await button('Add expense').click()
  await page.getByLabel('Merchant', { exact: true }).fill('Test diner')
  await page.getByLabel('Amount (₹)').fill('123.45')
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Food')
  await page.getByLabel('Reference No.').fill('TXN11223344')
  await page.getByRole('combobox', { name: 'Account', exact: true }).selectOption('')
  await button('Save expense').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('.wallet h2')).not.toHaveText(before)
  await button('View all').click()
  await page.getByPlaceholder('Search transactions').fill('Test diner')
  await page.locator('.entry').click()
  await expect(page.getByLabel('Reference No.')).toHaveValue('TXN11223344')
  await expect(page.getByRole('combobox', { name: 'Account', exact: true })).toHaveValue('')
  await page.getByLabel('Merchant', { exact: true }).fill('Test kitchen')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('checkbox').check()
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('.entry')).toHaveCount(0)
  await page.getByPlaceholder('Search transactions').fill('Test kitchen')
  const download = page.waitForEvent('download')
  await button('CSV').click()
  const csv = await download
  expect(csv.suggestedFilename()).toContain('Tandem')
  const stream = await csv.createReadStream()
  const content = (await stream.toArray()).join('')
  expect(content).toContain('Reference No.')
  expect(content).toContain('TXN11223344')
  await button('Settings').click()
  await expect(page.locator('.rule')).toContainText('Test kitchen')
  await button('Forget Test kitchen').click()
  await expect(page.locator('.rule')).toHaveCount(0)
  await page.getByRole('button', { name: /Switch to Mira/ }).click()
  await expect(page.locator('.wallet')).toBeVisible()
  await button('Transactions').click()
  await page.getByPlaceholder('Search transactions').fill('Test kitchen')
  await page.locator('.entry').click()
  await expect(button('Save changes')).toHaveCount(0)
  await button('Close').click()
  await button('Settings').click()
  await page.getByRole('button', { name: /Switch to Kabir/ }).click()
  await button('Transactions').click()
  await page.getByPlaceholder('Search transactions').fill('Test kitchen')
  await page.locator('.entry').click()
  page.once('dialog', (d) => d.accept())
  await button('Delete').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await button('Home').click()
  await expect(page.locator('.wallet h2')).toHaveText(before)
  expect(errors).toEqual([])
})
test('responsive layout, filters, review and sign-in boundaries', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  for (const width of [1440, 1024, 768, 430, 390, 360]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  await page.getByRole('button', { name: 'Previous month' }).click()
  await page.getByRole('button', { name: 'Next month' }).click()
  await page.locator('nav button').nth(4).click()
  await expect(page.locator('.entry')).toHaveCount(2)
  await page.getByRole('button', { name: 'Filters' }).click()
  await page.getByLabel('Account').selectOption('Bank of India')
  await expect(page.locator('.entry')).toHaveCount(1)
  await page.locator('.entry').click()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await page.getByLabel('Merchant', { exact: true }).fill('Amended')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.locator('.entry')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.locator('.rule')).toContainText('Amended')
})

test('the sunset is there before the household is', async ({ page }) => {
  await page.route('**/demo', () => {}) // never answers
  await page.goto('/')
  await expect(page.locator('.center .sky')).toHaveCSS('background-image', /gradient/)
})

test('household analytics, hidden amounts and transaction drill-downs', async ({ page }) => {
  const nav = (name: string) => page.locator('nav').getByRole('button', { name }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  const total = await page.locator('.sum').innerText()
  await button('Hide amounts').click()
  await expect(page.locator('main')).not.toContainText(/₹-?\d/)
  await nav('Analytics')
  await expect(page.locator('.metrics')).not.toContainText(/₹-?\d/)
  await button('Daily').click()
  await expect(button('Daily')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.graph').hover()
  await expect(page.locator('.tip')).not.toContainText(/₹-?\d/)
  await nav('Home')
  await button('Show amounts').click()
  await button('Details').click()
  await expect(page.locator('.big').first()).toHaveText(total)
  for (const width of [1360, 1024, 768, 430, 390, 360]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  await page.getByLabel('Group payments by').selectOption('account')
  await page.locator('.bar').filter({ hasText: 'Bank of India' }).click()
  await expect(page.locator('.selection')).toContainText('Bank of India')
  await expect(page.locator('.entry').first()).toContainText('Bank of India')
  await nav('Analytics')
  await page.locator('.heat button:enabled').last().click()
  await expect(page.locator('.entry').first()).toContainText('Today')
  await expect(page.locator('.entry')).toHaveCount(2)
  await nav('Analytics')
  const store = await page.locator('.row .label span').first().innerText()
  await page.locator('.row').first().click()
  await expect(page.locator('.entry .label span').first()).toHaveText(store)
  await nav('Home')
  await page.locator('.who').filter({ hasText: 'Mira' }).click()
  await expect(page.locator('.selection')).toContainText('Mira')
  await expect(page.locator('.entry .av').first()).toHaveText('M')
  await nav('Home')
  await page.locator('.item').filter({ hasText: 'Parking' }).click()
  await expect(page.locator('.entry .type').first()).toHaveText('Parking')
})

test('chart opens one day and an empty month shows no invented comparison', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.graph')
  await expect(graph.locator('.recharts-area-curve').first()).toBeVisible()
  await graph.click({ position: { x: 50, y: 65 } })
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible()
  await expect(page.locator('.selection')).toHaveText(/^\d{4}-\d{2}-01$/)
  await page.locator('nav').getByText('Home').click()
  await page.getByLabel('Month', { exact: true }).fill('2020-01')
  await expect(page.locator('.sum')).toHaveText('₹0')
  await expect(graph).toContainText('Add an expense')
  await expect(page.locator('.delta')).toHaveCount(0)
  await page.locator('nav').getByText('Analytics').click()
  await expect(page.locator('.heat button')).toHaveCount(31)
  await expect(page.locator('.metrics')).not.toContainText(/NaN|Infinity/)
  await expect(page.getByText('Average payment')).toBeVisible()
})

test('UPI setup explains the screenshot and text upload on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByText('Set up UPI capture').click()
  const setup = page.locator('details.upi')
  await setup.getByText('See the Shortcut flow').click()
  const flow = setup.locator('.shortcutStack')
  await expect(flow).toContainText('receipt_text → Extracted Text')
  await expect(flow).toContainText('receipt_image → Base64 Encoded')
  await expect(flow).toContainText('Text → Dictionary Value')
  await expect(setup).toContainText('Payment captured')
  await expect(setup).toContainText('Failed to record')
  await expect(setup).toContainText('Needs confirmation')
  const steps = setup.getByRole('listitem')
  await expect(steps).toHaveCount(7)
  await expect(steps.nth(0)).toContainText('Get Current App')
  await expect(steps.nth(1)).toContainText('Open App')
  await expect(steps.nth(1)).toContainText(/optional/i)
  await expect(setup).toContainText(/last four digits/i)
  await expect(steps.nth(2)).toContainText('Base64 Encode')
  await expect(steps.nth(2)).toContainText('Line Breaks')
  await expect(steps.nth(3)).toContainText('Create token')
  await expect(steps.nth(3)).toContainText('Authorization')
  await expect(steps.nth(4)).toContainText('receipt_text')
  await expect(steps.nth(4)).toContainText('receipt_image')
  await expect(setup).toContainText('Cloudflare')
  await expect(setup).toContainText('screenshot and extracted text')
  await expect(steps.nth(5)).toContainText('message')
  await expect(steps.nth(6)).toContainText('Choose a Shortcut')
  await expect(setup).toContainText('output of Extract Text from Image')
  await expect(setup).not.toContainText(
    /Match Text|Combine Text|Copy UPI pattern|existing shortcut|remove the model/i,
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
test('a failed capture can be corrected on a phone without a bank', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 })
  await page.goto('/')
  await page.locator('nav').getByText('Review').click()
  await expect(page.getByText('Failed to record', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Mango Tree Café/ }).click()
  await page.getByText('View receipt', { exact: true }).click()
  await expect(page.getByText('Sample receipt')).toBeVisible()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('')
  await page.getByRole('button', { name: '₹280' }).click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('280')
  await expect(page.locator('dialog select[name="account"]')).toHaveValue('')
  expect(
    await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy()
  const category = page.getByRole('combobox', { name: 'Category' })
  await expect(page.getByRole('checkbox')).toBeChecked()
  await category.selectOption('Uncategorized')
  await page.getByRole('button', { name: 'Save expense' }).click()
  await expect(page.getByRole('alert')).toContainText('Choose a category to remember')
  await category.selectOption('Food')
  await page.getByRole('button', { name: 'Save expense' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('Failed to record', { exact: true })).toHaveCount(0)
  await page.locator('nav').getByText('Transactions').click()
  await page.getByPlaceholder('Search transactions').fill('Mango Tree Café')
  await expect(page.locator('.entry')).toHaveCount(1)
  await expect(page.locator('.entry')).toContainText('₹280')
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.locator('.rule').filter({ hasText: 'Mango Tree Café' })).toHaveCount(1)
})

test('category shares follow focus and a ring segment opens matching payments', async ({
  page,
}) => {
  await page.goto('/')
  const first = page.locator('.item').first()
  const center = page.locator('.donut > div')
  await first.focus()
  const category = await center.locator('small').innerText()
  await expect(first).toContainText(category)
  await expect(center).toContainText(/\d+%/)
  await first.blur()
  await expect(center).toContainText('payments')
  const ring = page.locator('.donut svg')
  const box = (await ring.boundingBox())!
  // The largest segment always starts at twelve o’clock.
  await ring.click({ position: { x: box.width * 0.54, y: box.height * 0.09 } })
  await expect(page.locator('.selection')).toContainText(category)
  await page.locator('nav').getByText('Home').click()
  await expect(center).toContainText('payments')
})
test('reduced motion keeps page changes instant', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.locator('.wallet').waitFor()
  await page.locator('nav').getByText('Analytics').click()
  await expect(page.locator('.metrics')).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().map((a) => a.id))).toEqual([])
})

test('the pair ride to each page, park, and talk about real numbers', async ({ page }) => {
  await page.goto('/')
  const scene = page.locator('.scene')
  const tale = page.locator('.tale')
  await expect(scene).not.toHaveClass(/riding/)
  await expect(tale).toContainText(/Day \d+ of \d+|Last day/)
  await page.locator('nav').getByText('Review').click()
  await expect(scene).toHaveClass(/riding/)
  await expect(scene).not.toHaveClass(/riding/)
  // Earlier tests share this household and may have sorted some receipts.
  const waiting = Number(await page.locator('nav .badge').innerText())
  await expect(tale).toContainText(`${waiting} receipt`)
  await expect(scene.locator('.hung')).toHaveCount(waiting)
  await page.locator('nav').getByText('Transactions').click()
  await expect(tale).toContainText(/payments at/)
  await tale.click()
  await expect(tale).toContainText('The last stop was')
  await page.locator('nav').getByText('Home').click()
  await page.getByRole('button', { name: 'Hide amounts' }).click()
  await tale.click()
  await expect(tale).toContainText('••••')
  await page.getByLabel('Month', { exact: true }).fill('2020-01')
  await expect(tale).toContainText('No payments in January')
})
test('the scene never blocks the controls on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  await page.locator('.tale').click()
  await expect(page.locator('.tale')).toContainText('Biggest stop')
  await page.locator('.who').first().click()
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await page.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
test('the maker signs the page above the phone navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  const maker = page.getByRole('link', { name: /Developed by Atharv/ })
  await expect(maker).toHaveAttribute('href', 'https://github.com/atharv2802/tandem')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const [link, nav] = [await maker.boundingBox(), await page.locator('nav').boundingBox()]
  expect(link!.y + link!.height).toBeLessThan(nav!.y)
})
test('a long list of remembered merchants scrolls and can be searched', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  await page.evaluate(async () => {
    for (let i = 10; i < 30; i++) {
      const item = {
        merchant: 'Stall ' + i,
        amount: 100,
        paid_at: '2020-02-02T10:00',
        category: i === 17 ? 'Fuel' : 'Food',
        account: 'Cash',
        kind: 'Expense',
      }
      const body = JSON.stringify({ user: 0, name: 'save_entry', args: { item, remember: true } })
      await fetch('/demo', { method: 'POST', headers: { 'X-Tandem-Demo': '1' }, body })
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  const list = page.locator('.rules')
  expect((await list.boundingBox())!.height).toBeLessThanOrEqual(312)
  await list.getByText('Stall 29').scrollIntoViewIfNeeded()
  await expect(list.getByText('Stall 29')).toBeInViewport()
  await page.getByLabel('Search remembered merchants').fill('fuel')
  await expect(page.locator('.rule')).toHaveCount(1)
  await page.getByRole('button', { name: 'Forget Stall 17' }).click()
  await expect(page.getByText('No matches.')).toBeVisible()
})
test('a new payment lands on Home once and is counted in', async ({ page }) => {
  let ledger: any
  page.on('response', async (r) => {
    const body = await r.json().catch(() => null)
    if (body?.result?.entries) ledger = body.result
  })
  const total = page.locator('.wallet h2')
  const news = page.locator('.news')
  // Leaves enough time for anything new to have landed.
  const quiet = async () => {
    await expect(total).toBeVisible()
    await page.waitForTimeout(1600)
    await expect(news).toHaveCount(0)
  }
  // Forgets one item, as if it had arrived since the last visit.
  const forget = (id: string) =>
    page.evaluate((id) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('seen:'))!
      localStorage[key] = JSON.stringify(
        JSON.parse(localStorage[key]).filter((i: string) => i !== id),
      )
    }, id)
  await page.goto('/')
  await quiet() // a first visit does not replay old payments
  const after = await total.innerText()
  const month = await page.getByLabel('Month', { exact: true }).inputValue()
  const entry = ledger.entries.find((e: any) => e.captured && e.paid_at.startsWith(month))
  await forget(entry.id)
  await page.reload()
  await expect(total).toBeVisible()
  expect(await total.innerText()).not.toBe(after)
  await expect(page.locator('.falling')).toHaveCount(1)
  await expect(page.locator('.tale')).toContainText(entry.merchant)
  await expect(page.locator('.tale')).toContainText('₹')
  await expect(total).toHaveText(after)
  await page.locator('nav').getByText('Transactions').click()
  await page.locator('nav').getByText('Home').click()
  await quiet()
  await page.reload()
  await quiet()
  await expect(total).toHaveText(after)
  // Hidden amounts stay hidden in the bubble too.
  await forget(entry.id)
  await page.reload()
  await page.getByRole('button', { name: 'Hide amounts' }).click()
  await expect(page.locator('.tale')).toContainText(entry.merchant)
  await expect(page.locator('.tale')).not.toContainText(/₹\d/)
})
test('a receipt that missed the basket opens Review', async ({ page }) => {
  await page.route('**/demo', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (body.result?.captures)
      body.result.captures.push({
        id: '00000000-0000-4000-8000-000000000001',
        payer: body.result.members[0].id,
        attempt: 1,
        reason: 'Could not verify this payment.',
        created_at: new Date().toISOString(),
        draft: {
          merchant: 'Paper Lantern',
          amounts: [],
          category: 'Food',
          paid_at: '',
          reference: '',
          account: '',
        },
      })
    await route.fulfill({ response, json: body })
  })
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  await page.waitForTimeout(1600)
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('seen:'))!
    localStorage[key] = JSON.stringify(
      JSON.parse(localStorage[key]).filter((i: string) => !i.startsWith('00000000-0000-4000-8000')),
    )
  })
  await page.reload()
  await expect(page.locator('.falling.missed')).toHaveCount(1)
  await page.locator('.tale').getByText('One receipt missed the basket').click()
  await expect(page.getByText('Failed to record', { exact: true })).toBeVisible()
})
test('the sky moves behind every page and rests with reduced motion', async ({ page }) => {
  const moving = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => (a.effect as KeyframeEffect).target?.closest('.backdrop')).length,
    )
  await page.goto('/')
  for (const name of ['Analytics', 'Transactions', 'Review', 'Home']) {
    await page.locator('nav').getByText(name).click()
    expect(await moving()).toBeGreaterThan(10)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await moving()).toBe(0)
})
test('Home looks ahead to missing bills, odd payments and the month end', async ({ page }) => {
  let today = '2026-05-20'
  const pay = (id: number, day: string, merchant: string, amount: number, category: string) => ({
    ...{ original: merchant, account: '', kind: 'Expense', notes: '', reference: null },
    ...{ captured: true, review: '', id: String(id), payer: '', paid_at: day + 'T10:00:00' },
    ...{ merchant, amount: amount * 100, category },
  })
  await page.route('**/demo', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (body.result?.entries) {
      const entries = [
        pay(1, '2026-05-19', 'Paper Lantern', 500, 'Food'),
        pay(2, '2026-05-19', 'Paper Lantern', 500, 'Food'),
        pay(3, '2026-05-08', 'Fast Fibre', 2000, 'Utilities'),
        pay(4, '2026-04-10', 'City Power', 1700, 'Utilities'),
        pay(5, '2026-04-08', 'Fast Fibre', 1000, 'Utilities'),
        pay(6, '2026-03-09', 'City Power', 1900, 'Utilities'),
        pay(7, '2026-03-08', 'Fast Fibre', 1000, 'Utilities'),
      ].filter((e) => e.paid_at < today + 'T99')
      for (const e of entries) e.payer = body.result.members[0].id
      Object.assign(body.result, { entries, captures: [] })
    }
    await route.fulfill({ response, json: body })
  })
  await page.clock.setFixedTime(today + 'T12:00:00+05:30')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  const ahead = page.locator('.ahead')
  await expect(ahead).toContainText('City PowerUsually by 10 MayNot seen yet~₹1,800')
  await expect(ahead).toContainText('Paper Lantern, paid twice?2 payments of ₹500 on 19 May')
  await expect(ahead).toContainText('Fast Fibre is higher₹2,000, usually about ₹1,000')
  // ₹1,000 over 20 of 31 days, plus ₹2,000 paid and ₹1,800 to come.
  await expect(ahead).toContainText('Heading for about ₹5,350 by 31 May')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByRole('button', { name: 'Hide amounts' }).click()
  await expect(ahead).not.toContainText(/₹\d/)
  await page.getByRole('button', { name: 'Show amounts' }).click()
  await ahead.locator('.odd', { hasText: 'Lantern' }).getByText('It’s fine').click()
  await expect(ahead).not.toContainText('Paper Lantern')
  await page.reload()
  await expect(ahead).toContainText('Fast Fibre is higher')
  await expect(ahead).not.toContainText('Paper Lantern')
  await ahead.getByText('City Power').click()
  await expect(page.locator('.entry')).toHaveCount(2)
  await page.locator('nav').getByText('Analytics').click()
  await expect(page.locator('.metrics')).toContainText('₹5,350Daily pace plus 1 bill to come')
  // The first days of a month say too little for an estimate. Last month stays quiet.
  today = '2026-05-02'
  await page.clock.setFixedTime(today + 'T12:00:00+05:30')
  await page.goto('/')
  await expect(ahead).toContainText('Fast FibreUsually by 8 May~₹1,000')
  await expect(ahead).not.toContainText(/Heading|Not seen/)
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(ahead).toHaveCount(0)
})
test('the month’s receipt adds up, and saves as a picture', async ({ page }) => {
  const pay = (id: number, day: string, amount: number, category: string, kind = 'Expense') => ({
    ...{ original: 'Shop', merchant: 'Shop', account: '', notes: '', reference: null, kind },
    ...{ captured: true, review: '', id: String(id), payer: '', paid_at: day + 'T10:00:00' },
    ...{ amount: amount * 100, category },
  })
  await page.route('**/demo', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (body.result?.entries) {
      const entries = [
        pay(1, '2026-06-01', 90, 'Food'),
        pay(2, '2026-05-31', 700, 'Food'),
        pay(3, '2026-05-20', 200, 'Shopping', 'Refund'),
        pay(4, '2026-05-19', 1000, 'Shopping'),
        pay(5, '2026-05-02', 9000, 'Transfers', 'Transfer'),
        pay(6, '2026-04-10', 2000, 'Food'),
      ]
      for (const e of entries) e.payer = body.result.members[0].id
      const draft = { merchant: '', amounts: [], category: '', account: '', reference: null }
      const capture = { id: '7', payer: entries[0].payer, reason: 'No amount found.', rule: null }
      const captures = [{ ...capture, draft, created_at: '2026-05-31T18:00:00Z' }]
      Object.assign(body.result, { entries, captures })
    }
    await route.fulfill({ response, json: body })
  })
  await page.clock.setFixedTime('2026-06-02T12:00:00+05:30')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const receipt = page.getByRole('dialog')
  await page.getByText('Your May receipt is ready').click()
  await expect(receipt).toContainText('2 payments · 25% less than April')
  await expect(receipt).toContainText('Shopping ₹1,000Food ₹700Refunds −₹200Total ₹1,500')
  await expect(receipt).toContainText('1 receipt is not in this total yet.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const download = page.waitForEvent('download')
  await button('Save picture').click()
  const picture = await download
  expect(picture.suggestedFilename()).toBe('Tandem-May-2026.jpg')
  const bytes = Buffer.concat(await (await picture.createReadStream()).toArray())
  expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff')
  await button('Open Review').click()
  await expect(page.getByText('Failed to record')).toBeVisible()
  await expect(receipt).toHaveCount(0)
  // This month can be printed early. Hidden amounts stay hidden.
  await page.locator('nav').getByText('Home').click()
  await button('Hide amounts').click()
  await button('Receipt').click()
  await expect(receipt).toContainText('1–2 June 2026')
  await expect(receipt).toContainText('1 payment so far')
  await expect(receipt).not.toContainText(/₹\d/)
  await button('Close').click()
  await expect(receipt).toHaveCount(0)
  await page.clock.setFixedTime('2026-06-08T12:00:00+05:30')
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  await expect(page.getByText('Your May receipt is ready')).toHaveCount(0)
})
test('one switch in Settings turns the notification on and off', async ({ page, request }) => {
  // A stand-in for the push service, so that no test leaves this computer.
  await page.addInitScript(() => {
    const phone = {
      endpoint: 'https://web.push.apple.com/test',
      toJSON: () => ({ endpoint: phone.endpoint, keys: { p256dh: 'a', auth: 'b' } }),
      unsubscribe: async () => delete localStorage.phone,
    }
    PushManager.prototype.getSubscription = async () => (localStorage.phone ? phone : null) as any
    PushManager.prototype.subscribe = async () => ((localStorage.phone = 'on'), phone) as any
    Notification.requestPermission = async () => (localStorage.answer ?? 'granted') as any
  })
  const saved: any[] = []
  page.on('request', (r) => {
    const body = r.url().endsWith('/demo') ? r.postDataJSON() : {}
    if (body.name === 'save_device') saved.push(body.args.secrets)
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.locator('.panel', { hasText: 'When Mira pays' })
  await page.evaluate(() => (localStorage.answer = 'denied'))
  await panel.getByText('Notify this phone').click()
  await expect(panel.getByRole('alert')).toContainText('Notifications are blocked')
  await page.evaluate(() => (localStorage.answer = 'granted'))
  await panel.getByText('Notify this phone').click()
  await expect(panel.getByText('Turn off on this phone')).toBeEnabled()
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await panel.getByText('Turn off on this phone').click()
  await expect(panel.getByText('Notify this phone')).toBeEnabled()
  expect(saved).toEqual([{ p256dh: 'a', auth: 'b' }, { p256dh: 'a', auth: 'b' }, null])
  // Everything the Home Screen needs is served.
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.display).toBe('standalone')
  for (const { src } of [...manifest.icons, { src: 'icon-180.png' }])
    expect((await request.get('/' + src)).headers()['content-type']).toBe('image/png')
})
test('the Home Screen app asks on the first tap and stays on until turned off', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const phone = {
      endpoint: 'https://web.push.apple.com/default',
      toJSON: () => ({ endpoint: phone.endpoint, keys: { p256dh: 'a', auth: 'b' } }),
      unsubscribe: async () => delete localStorage.phone,
    }
    PushManager.prototype.getSubscription = async () => (localStorage.phone ? phone : null) as any
    PushManager.prototype.subscribe = async () => ((localStorage.phone = 'on'), phone) as any
    Object.defineProperty(Notification, 'permission', {
      get: () => localStorage.answer ?? 'default',
    })
    Notification.requestPermission = async () => {
      localStorage.asked = Number(localStorage.asked ?? 0) + 1
      return (localStorage.answer = 'granted') as any
    }
    const real = window.matchMedia.bind(window)
    window.matchMedia = (q) => (q.includes('standalone') ? ({ matches: true } as any) : real(q))
  })
  const panel = page.locator('.panel', { hasText: 'When Mira pays' })
  const settings = page.getByRole('button', { name: 'Settings' })
  await page.goto('/')
  await expect(page.locator('.wallet')).toBeVisible()
  expect(await page.evaluate(() => localStorage.asked)).toBeUndefined()
  await settings.click()
  await expect(panel.getByText('Turn off on this phone')).toBeEnabled()
  await page.reload()
  await settings.click()
  await panel.getByText('Turn off on this phone').click()
  await expect(panel.getByText('Notify this phone')).toBeEnabled()
  await page.reload()
  await settings.click()
  await expect(panel.getByText('Notify this phone')).toBeEnabled()
  await panel.getByText('Notify this phone').click()
  await expect(panel.getByText('Turn off on this phone')).toBeEnabled()
  expect(await page.evaluate(() => localStorage.quiet)).toBeUndefined()
})
test('an iPhone in Safari is told to add Tandem to the Home Screen first', async ({ page }) => {
  await page.addInitScript(() => delete (window as any).PushManager)
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Share → Add to Home Screen')).toBeVisible()
  await expect(page.getByText('Notify this phone')).toHaveCount(0)
})
test('savings stay apart from spending, fill a goal, and take in a payment', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const nav = (name: string) => page.locator('nav').getByText(name).click()
  const card = (name: string) => page.locator('.metrics .panel').filter({ hasText: name })
  const rupees = async (name: string) =>
    Number((await card(name).locator('.big').innerText()).replace(/[^\d.]/g, ''))
  const spent = await page.locator('.wallet h2').innerText()
  await nav('Savings')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  const [added, total] = [await rupees('Saved in'), await rupees('Total savings')]

  await button('New goal').click()
  await page.getByLabel('What for?').fill('Blue sofa')
  await page.getByLabel('How much? (₹)').fill('20000')
  await button('Save').click()
  const goal = page.locator('.goal').filter({ hasText: 'Blue sofa' })
  await expect(goal).toContainText('0%')
  async function add(amount: string, kind: string) {
    await button('Add savings').click()
    await page.getByLabel('Amount (₹)').fill(amount)
    await page.getByLabel('Type').selectOption(kind)
    await page.getByLabel('Goal').selectOption('Blue sofa')
    await button('Save').click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await add('5000', 'Saved')
  await expect(goal).toContainText('25%')
  await add('10000', 'Already saved')
  await expect(goal).toContainText('75%')
  await add('1000', 'Taken out')
  await expect(goal).toContainText('70%')
  await expect(card('Saved in')).toContainText('₹1,000 taken out')
  expect(await rupees('Saved in')).toBe(added + 5000)
  expect(await rupees('Total savings')).toBe(total + 14000)
  await nav('Home')
  await expect(page.locator('.wallet h2')).toHaveText(spent)
  await button('Hide amounts').click()
  await nav('Savings')
  await expect(page.locator('main')).not.toContainText(/₹\d/)
  await nav('Home')
  await button('Show amounts').click()

  // A payment that was really savings leaves the month's spending.
  await button('Add expense').click()
  await page.getByLabel('Merchant', { exact: true }).fill('Index fund house')
  await page.getByLabel('Amount (₹)').fill('2500')
  await button('Save expense').click()
  await expect(page.locator('.wallet h2')).not.toHaveText(spent)
  const payment = page.locator('.entry').filter({ hasText: 'Index fund house' })
  await payment.click()
  await button('This was savings').click()
  await expect(page.getByLabel('Amount (₹)')).toHaveValue('2500')
  await button('Save').click()
  await expect(page.locator('.wallet h2')).toHaveText(spent)
  await payment.click()
  await expect(page.getByRole('dialog')).toContainText('Counted in Savings.')
  await expect(button('This was savings')).toHaveCount(0)
  await button('Close').click()
  await nav('Savings')
  const saving = page.locator('.saving').filter({ hasText: 'Index fund house' })
  await expect(saving).toContainText('₹2,500')

  // The other person sees it but cannot change it.
  await button('Settings').click()
  await page.getByRole('button', { name: /Switch to Mira/ }).click()
  await nav('Savings')
  await saving.click()
  await expect(page.getByRole('dialog')).toContainText('Saved by Kabir')
  await expect(button('Save')).toHaveCount(0)
  await button('Close').click()
  page.on('dialog', (d) => d.accept())
  await goal.click()
  await button('Delete').click()
  await expect(goal).toHaveCount(0)
  expect(await rupees('Total savings')).toBe(total + 16500)
})
test('the sibling apps open from the header, and a page is there at once', async ({ page }) => {
  for (const width of [360, 700, 900, 1360]) {
    await page.setViewportSize({ width, height: 780 })
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'Open Lantern' })).toHaveAttribute(
      'href',
      'https://lantern-9tn.pages.dev/demo/',
    )
    await expect(page.getByRole('link', { name: 'Open Trellis' })).toHaveAttribute(
      'href',
      'https://trellis-bcx.pages.dev/demo/',
    )
    await expect
      .poll(() => page.evaluate(() => [...document.images].every((i) => i.naturalWidth)))
      .toBe(true)
    // Nothing in the header touches its neighbour or leaves the page.
    const [apps, right] = [page.locator('.apps'), page.locator('.head .right')]
    const [a, b] = [(await apps.boundingBox())!, (await right.boundingBox())!]
    expect(a.x + a.width).toBeLessThan(b.x)
    if (width > 690)
      expect(a.x + a.width).toBeLessThanOrEqual((await page.locator('.nav').boundingBox())!.x)
    expect(b.x + b.width).toBeLessThanOrEqual(width)
  }
  await page.getByRole('button', { name: 'Savings' }).click()
  await page.getByRole('button', { name: 'Analytics' }).click()
  await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible()
})
