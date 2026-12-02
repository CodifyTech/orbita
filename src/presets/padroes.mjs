// Regex (como texto, para caberem no plano JSON) que classificam as linhas do log de cada serviço.

export const PADROES_PHP = {
  erro: 'ERROR|CRITICAL|FAIL|Fatal error|Uncaught|SQLSTATE|ECONNREFUSED|EADDRINUSE|Exception|\\bError\\b|\\bErro\\b',
  aviso: 'WARN|Warning|DEPRECATED|NOTICE',
}

export const PADROES_NODE = {
  erro: '\\berror\\b|ERR!|Failed to|EADDRINUSE|ECONNREFUSED|Uncaught|Exception|\\bErro\\b',
  aviso: '\\bwarn(ing)?\\b|deprecated',
}

export const PADROES_DOTNET = {
  erro: '\\bfail\\b|\\berror\\b|Unhandled exception|Exception',
  aviso: '\\bwarn\\b|warning',
}

// Uvicorn/LangChain: "ERROR:" do Uvicorn, tracebacks e módulos faltando.
export const PADROES_PYTHON = {
  erro: 'Traceback|\\bERROR\\b|\\bCRITICAL\\b|ModuleNotFoundError|ImportError|Exception|address already in use|EADDRINUSE|\\bErro\\b',
  aviso: '\\bWARNING\\b|\\bWARN\\b|DeprecationWarning|deprecated',
}

// Metro/Expo: além do próprio Metro, o log traz o console do aparelho (" ERROR  …", " WARN  …").
export const PADROES_EXPO = {
  erro: 'Bundling failed|Unable to resolve|\\bERROR\\b|\\bError:|EADDRINUSE|ECONNREFUSED|Uncaught|\\bErro\\b',
  aviso: '\\bWARN\\b|\\bwarning\\b|deprecated',
}
