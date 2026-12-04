// Registro dos comandos. A ordem daqui é a ordem em que o `help` os mostra.
import banner from './banner.mjs'
import build from './build.mjs'
import completar from './completar.mjs'
import completion from './completion.mjs'
import dev from './dev.mjs'
import doctor from './doctor.mjs'
import help from './help.mjs'
import init from './init.mjs'
import keystore from './keystore.mjs'
import parar from './parar.mjs'
import setup from './setup.mjs'
import update from './update.mjs'

/** @type {import('./tipos.mjs').Comando[]} */
export const COMANDOS = [dev, build, keystore, parar, doctor, setup, init, update, completion, help, completar, banner]

/** @returns {import('./tipos.mjs').Comando | undefined} */
export const buscarComando = nome => COMANDOS.find(comando => comando.nome === nome)
