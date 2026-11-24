import type { SearchGateway, SearchPage, SearchRequest } from '#common/contracts'
import { TermousApiError, TermousApiTransport } from '#shared/api'

export class SearchClient extends TermousApiTransport implements SearchGateway {
  async search(body: SearchRequest, signal?: AbortSignal): Promise<SearchPage> {
    try {
      return await this.request<SearchPage>('/api/v1/search', { method: 'POST', body, signal })
    } catch (error) {
      if (error instanceof TermousApiError && error.status === 404) return { state: 'unavailable', items: [] }
      throw error
    }
  }
}
