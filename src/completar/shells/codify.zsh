# Autocomplete do codify (Codify Órbita) para o zsh.
# Gerado por `codify completion zsh`; `codify completion instalar` regenera. Não edite.
#
#   Tab         completa comandos, flags e nomes de serviço (--only=, --except=)
#   texto cinza sugere o comando (ex.: `codify dev` logo depois do `codify setup`); Tab aceita

_codify_estado=${CODIFY_ESTADO:-$HOME/.codify}
_codify_comandos=(@COMANDOS_ZSH@)

# ── Tab: quem responde é o próprio `codify completar` ────────────────────────────────────────────
_codify() {
  local -a candidatos
  candidatos=("${(@f)$(codify completar "--linha=$LBUFFER" 2>/dev/null)}")
  [[ -n ${candidatos[1]} ]] && compadd -U -Q -- "${candidatos[@]}"
}

(( $+functions[compdef] )) || { autoload -Uz compinit && compinit }
compdef _codify codify

# ── Texto cinza ──────────────────────────────────────────────────────────────────────────────────
zmodload zsh/datetime 2>/dev/null

# Sugestão pendente (mesmo formato do src/completar/sugestao.mjs): linha 1 = segundos desde 1970, linha 2 = comando; vale 1 dia.
_codify_pendente() {
  local arquivo=$_codify_estado/proxima instante comando
  REPLY=''
  [[ -r $arquivo ]] || return 1
  { read -r instante; read -r comando; } < $arquivo
  [[ $instante == <-> && -n $comando ]] || return 1
  (( EPOCHSECONDS >= instante && EPOCHSECONDS - instante <= 86400 )) || return 1
  REPLY=$comando
}

_codify_destaque=''
_codify_fantasma() {
  POSTDISPLAY=''
  region_highlight=("${(@)region_highlight:#$_codify_destaque}")
  _codify_destaque=''
  [[ $BUFFER == codify* && $CURSOR -eq ${#BUFFER} ]] || return 0

  local candidato
  local -a lista=("${_codify_comandos[@]}")
  _codify_pendente && lista=("$REPLY" "${lista[@]}")

  for candidato in "${lista[@]}"; do
    if [[ $candidato == "$BUFFER"* && ${#candidato} -gt ${#BUFFER} ]]; then
      POSTDISPLAY=${candidato#"$BUFFER"}
      _codify_destaque="$(( ${#PREDISPLAY} + ${#BUFFER} )) $(( ${#PREDISPLAY} + ${#BUFFER} + ${#POSTDISPLAY} )) fg=8"
      region_highlight+=("$_codify_destaque")
      return 0
    fi
  done
}

# Tab aceita o texto cinza em `codify` e `codify <comando>`; no resto, é o Tab de sempre.
_codify_tab_original=${${(z)"$(bindkey '^I')"}[2]}
[[ $_codify_tab_original == _codify_tab || -z $_codify_tab_original ]] && _codify_tab_original=expand-or-complete

_codify_tab() {
  if [[ -n $POSTDISPLAY && $BUFFER == codify* && ${#${(z)BUFFER}} -le 2 ]]; then
    BUFFER+=$POSTDISPLAY
    CURSOR=${#BUFFER}
    POSTDISPLAY=''
  else
    zle $_codify_tab_original
  fi
}

autoload -Uz add-zle-hook-widget
zle -N _codify_fantasma
zle -N _codify_tab
add-zle-hook-widget line-pre-redraw _codify_fantasma
bindkey '^I' _codify_tab
