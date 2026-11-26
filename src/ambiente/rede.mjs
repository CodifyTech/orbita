// Rede da máquina: o IP da rede local, para o celular no mesmo Wi-Fi achar o servidor de dev.
import os from 'node:os'

/** Adaptadores que não são a rede de verdade (VMs, contêineres, VPNs, loopback). */
const VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|^br-|^veth|^virbr|^utun|tailscale|ZeroTier|Loopback/i

/**
 * Prefixos de MAC de placas virtuais. No Windows o nome não ajuda: o host-only do VirtualBox
 * aparece como "Ethernet 3" (192.168.56.1), e ganharia do Wi-Fi.
 * VirtualBox (08:00:27, 0a:00:27), VMware (00:05:69, 00:0c:29, 00:1c:14, 00:50:56), Hyper-V
 * (00:15:5d), Parallels (00:1c:42) e Docker (02:42).
 */
const MAC_VIRTUAL = /^(?:08:00:27|0a:00:27|00:05:69|00:0c:29|00:1c:14|00:50:56|00:15:5d|00:1c:42|02:42)/i

/**
 * Prioridade de um IPv4 privado (menor é melhor), ou null se não é privado.
 * 192.168.x (rede de casa/escritório) > 10.x > 172.16–31.x (muito usado por Docker e VPN).
 *
 * @param {string} ip
 * @returns {number | null}
 */
function prioridade(ip) {
  const [a, b] = ip.split('.').map(Number)

  if (a === 192 && b === 168) {
    return 0
  }

  if (a === 10) {
    return 1
  }

  if (a === 172 && b >= 16 && b <= 31) {
    return 2
  }

  return null
}

/**
 * IPv4 privado da rede local (o que o celular no mesmo Wi-Fi alcança), ou null se não há.
 * Ignora loopback, endereços internos e adaptadores virtuais (WSL, Hyper-V, Docker, VPN…), pelo nome
 * ou pelo MAC.
 * Entre os que sobram, prefere 192.168 > 10 > 172.16–31; no empate, o primeiro adaptador.
 *
 * @param {{ interfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]> }} [opcoes]
 * @returns {string | null}
 */
export function ipDaRedeLocal({ interfaces = os.networkInterfaces() } = {}) {
  let melhor = null
  let melhorPrioridade = Infinity

  for (const [nome, enderecos] of Object.entries(interfaces ?? {})) {
    if (VIRTUAL.test(nome)) {
      continue
    }

    for (const endereco of enderecos ?? []) {
      const ipv4 = endereco.family === 'IPv4' || endereco.family === 4

      if (!ipv4 || endereco.internal || MAC_VIRTUAL.test(endereco.mac ?? '')) {
        continue
      }

      const nivel = prioridade(endereco.address)

      if (nivel !== null && nivel < melhorPrioridade) {
        melhor = endereco.address
        melhorPrioridade = nivel
      }
    }
  }

  return melhor
}
