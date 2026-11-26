import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ipDaRedeLocal } from '../../src/ambiente/rede.mjs'

const ipv4 = (address, internal = false) => ({ address, family: 'IPv4', internal, netmask: '255.255.255.0', mac: '', cidr: null })
const ipv6 = address => ({ address, family: 'IPv6', internal: false, netmask: 'ffff:ffff:ffff:ffff::', mac: '', cidr: null, scopeid: 0 })

describe('ipDaRedeLocal', () => {
  it('Windows: pega o Wi-Fi e ignora WSL, Hyper-V e loopback', () => {
    const interfaces = {
      'vEthernet (WSL (Hyper-V firewall))': [ipv4('172.24.160.1')],
      'vEthernet (Default Switch)': [ipv4('192.168.112.1')],
      'Wi-Fi': [ipv6('fe80::1c2b:3d4e:5f60:7182'), ipv4('192.168.0.15')],
      'Loopback Pseudo-Interface 1': [ipv4('127.0.0.1', true)],
    }

    assert.equal(ipDaRedeLocal({ interfaces }), '192.168.0.15')
  })

  it('Windows: o host-only do VirtualBox com nome "Ethernet 3" sai pelo MAC', () => {
    const interfaces = {
      'Ethernet 3': [{ ...ipv4('192.168.56.1'), mac: '0a:00:27:00:00:08' }],
      'Ethernet 4': [{ ...ipv4('192.168.56.2'), mac: '08:00:27:00:00:04' }],
      'Wi-Fi': [{ ...ipv4('192.168.0.140'), mac: 'c0:b5:d7:1b:60:8f' }],
    }

    assert.equal(ipDaRedeLocal({ interfaces }), '192.168.0.140')
  })

  it('Windows: Ethernet com 10.x vale quando não há 192.168', () => {
    const interfaces = {
      'VirtualBox Host-Only Network': [ipv4('192.168.56.1')],
      Ethernet: [ipv4('10.0.0.42')],
      'vEthernet (WSL)': [ipv4('172.28.0.1')],
    }

    assert.equal(ipDaRedeLocal({ interfaces }), '10.0.0.42')
  })

  it('Linux: prefere 192.168 ao 10.x e ignora docker0, br- e veth', () => {
    const interfaces = {
      lo: [ipv4('127.0.0.1', true)],
      eth0: [ipv4('10.1.2.3')],
      wlan0: [ipv4('192.168.1.80')],
      docker0: [ipv4('172.17.0.1')],
      'br-3f2a1b': [ipv4('172.18.0.1')],
      veth12ab: [ipv4('172.17.0.5')],
    }

    assert.equal(ipDaRedeLocal({ interfaces }), '192.168.1.80')
  })

  it('172.16–31 só quando é o que há; 172.32 e IP público não contam', () => {
    assert.equal(ipDaRedeLocal({ interfaces: { eth0: [ipv4('172.20.5.9')] } }), '172.20.5.9')
    assert.equal(ipDaRedeLocal({ interfaces: { eth0: [ipv4('172.32.0.1')] } }), null)
    assert.equal(ipDaRedeLocal({ interfaces: { eth0: [ipv4('200.150.10.1')] } }), null)
  })

  it('aceita family numérica (Node 18.0–18.3)', () => {
    const interfaces = { 'Wi-Fi': [{ address: '192.168.0.7', family: 4, internal: false }] }

    assert.equal(ipDaRedeLocal({ interfaces }), '192.168.0.7')
  })

  it('sem rede, null', () => {
    assert.equal(ipDaRedeLocal({ interfaces: { lo: [ipv4('127.0.0.1', true)] } }), null)
    assert.equal(ipDaRedeLocal({ interfaces: {} }), null)
  })

  it('sem parâmetro, lê as interfaces reais sem quebrar', () => {
    const ip = ipDaRedeLocal()

    assert.ok(ip === null || /^\d+\.\d+\.\d+\.\d+$/.test(ip))
  })
})
