import assert from 'node:assert/strict'
import test from 'node:test'
import { createProductTourProgress } from './productTourProgress.ts'
import { PRODUCT_TOUR_STORAGE_KEY, hasCompletedCurrentProductTour } from './productTourStorage.ts'
import { getProductTourTopic } from './productTourTopics.ts'

function memoryStorage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('旧版导览记录阻止重复自动导览，专题保持独立', () => {
  const storage = memoryStorage()
  storage.setItem(PRODUCT_TOUR_STORAGE_KEY, '4')
  const progress = createProductTourProgress(() => storage)
  assert.equal(progress.shouldOfferBasics(), false)
  const automation = getProductTourTopic('automation')
  const store = progress.forTopic(automation.id)
  assert.equal(hasCompletedCurrentProductTour(store, automation.version), false)
  store.writeCompletedVersion(automation.version)
  assert.equal(hasCompletedCurrentProductTour(store, automation.version), true)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('agent'), getProductTourTopic('agent').version), false)
  assert.equal(storage.getItem(PRODUCT_TOUR_STORAGE_KEY), '4')
})

test('看过基础导览即可停止自动提示，不伪造专题完成状态', () => {
  const storage = memoryStorage()
  const progress = createProductTourProgress(() => storage)
  assert.equal(progress.shouldOfferBasics(), true)
  progress.markBasicsSeen()
  assert.equal(createProductTourProgress(() => storage).shouldOfferBasics(), false)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('basics'), getProductTourTopic('basics').version), false)
})

test('内容更新仅影响对应专题的完成标记，旧用户不会重复自动导览', () => {
  const storage = memoryStorage()
  storage.setItem('termous.ui.productTour.topic.basics', '7')
  storage.setItem('termous.ui.productTour.topic.files', '5')
  storage.setItem('termous.ui.productTour.topic.notes', '1')
  storage.setItem('termous.ui.productTour.topic.highlights', '1')
  const progress = createProductTourProgress(() => storage)
  assert.equal(progress.shouldOfferBasics(), false)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('basics'), getProductTourTopic('basics').version), false)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('files'), getProductTourTopic('files').version), false)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('notes'), getProductTourTopic('notes').version), true)
  assert.equal(hasCompletedCurrentProductTour(progress.forTopic('highlights'), getProductTourTopic('highlights').version), false)
})

test('存储不可用时仍可使用向导且本次不重复自动提示', () => {
  const progress = createProductTourProgress(() => { throw new Error('不可用') })
  assert.equal(progress.shouldOfferBasics(), true)
  progress.markBasicsSeen()
  assert.equal(progress.shouldOfferBasics(), false)
  assert.equal(progress.forTopic('agent').writeCompletedVersion(getProductTourTopic('agent').version), false)
})
