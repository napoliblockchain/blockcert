import { Hono } from 'hono'
import { chainsFromEnv, enabledChains } from '../chains'
import type { AppEnv } from '../env'

/** Public list of enabled chains for the frontend (no secrets: RPC URLs stay server-side). */
export const chainRoutes = new Hono<AppEnv>().get('/', (c) =>
  c.json({
    ok: true,
    chains: enabledChains(chainsFromEnv(c.env)).map(({ id, namespace, chainId, name, testnet, registryAddress }) => ({
      id,
      namespace,
      chainId,
      name,
      testnet,
      registryAddress,
    })),
  }),
)
