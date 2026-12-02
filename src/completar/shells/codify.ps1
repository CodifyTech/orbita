# Autocomplete do codify (Codify Órbita) para o PowerShell 7+.
# Gerado por `codify completion powershell`; `codify completion instalar` regenera. Não edite.
#
#   Tab         completa comandos, flags e nomes de serviço (--only=, --except=)
#   texto cinza sugere o comando (ex.: `codify dev` logo depois do `codify setup`); Tab aceita

if ($PSVersionTable.PSVersion.Major -lt 7) { return }

$global:CodifyEstado = if ($env:CODIFY_ESTADO) { $env:CODIFY_ESTADO } else { Join-Path $HOME '.codify' }

# ── Tab: quem responde é o próprio `codify completar` ────────────────────────────────────────────
Register-ArgumentCompleter -Native -CommandName codify -ScriptBlock {
  param($palavra, $ast, $cursor)

  $linha = $ast.Extent.Text.Substring(0, $cursor - $ast.Extent.StartOffset)
  $candidatos = @(codify completar "--linha=$linha" 2>$null)

  foreach ($candidato in $candidatos) {
    if ($candidato) {
      [System.Management.Automation.CompletionResult]::new($candidato, $candidato, 'ParameterValue', $candidato)
    }
  }
}

# ── Texto cinza: um preditor do PSReadLine (precisa do PowerShell 7.2+ e do PSReadLine) ──────────
if ($PSVersionTable.PSVersion -lt [version]'7.2' -or -not (Get-Module PSReadLine)) { return }

$global:CodifyPreditor = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Management.Automation;
using System.Management.Automation.Subsystem;
using System.Management.Automation.Subsystem.Prediction;
using System.Threading;

namespace CodifyOrbita
{
    public sealed class Preditor : ICommandPredictor
    {
        private static readonly string[] Comandos = new string[] { @COMANDOS_CS@ };
        private readonly string _arquivo;

        public Preditor(string arquivo)
        {
            _arquivo = arquivo;
            Id = new Guid("7f3c1a52-9b6e-4d38-8a41-2c5e0d9b6a17");
        }

        public Guid Id { get; }
        public string Name { get { return "CodifyOrbita"; } }
        public string Description { get { return "Sugere comandos do codify (Codify Órbita)."; } }

        public bool CanAcceptFeedback(PredictionClient client, PredictorFeedbackKind feedback) { return false; }
        public void OnSuggestionDisplayed(PredictionClient client, uint session, int countOrIndex) { }
        public void OnSuggestionAccepted(PredictionClient client, uint session, string acceptedSuggestion) { }
        public void OnCommandLineAccepted(PredictionClient client, IReadOnlyList<string> history) { }
        public void OnCommandLineExecuted(PredictionClient client, string commandLine, bool success) { }

        public SuggestionPackage GetSuggestion(PredictionClient client, PredictionContext context, CancellationToken cancellationToken)
        {
            string entrada = context.InputAst.Extent.Text.TrimStart();

            if (!entrada.StartsWith("codify", StringComparison.OrdinalIgnoreCase))
            {
                return default(SuggestionPackage);
            }

            var sugestoes = new List<PredictiveSuggestion>();
            string pendente = LerPendente();

            if (pendente != null && Casa(pendente, entrada))
            {
                sugestoes.Add(new PredictiveSuggestion(pendente));
            }

            foreach (string comando in Comandos)
            {
                if (comando != pendente && Casa(comando, entrada))
                {
                    sugestoes.Add(new PredictiveSuggestion(comando));
                }
            }

            return sugestoes.Count == 0 ? default(SuggestionPackage) : new SuggestionPackage(sugestoes);
        }

        private static bool Casa(string comando, string entrada)
        {
            return comando.Length > entrada.Length && comando.StartsWith(entrada, StringComparison.OrdinalIgnoreCase);
        }

        // Mesmo formato do src/completar/sugestao.mjs: linha 1 = segundos desde 1970, linha 2 = comando; vale 1 dia.
        private string LerPendente()
        {
            try
            {
                if (!File.Exists(_arquivo)) { return null; }
                string[] linhas = File.ReadAllLines(_arquivo);
                long instante;
                if (linhas.Length < 2 || !long.TryParse(linhas[0], out instante)) { return null; }
                long idade = DateTimeOffset.UtcNow.ToUnixTimeSeconds() - instante;
                return idade < 0 || idade > 86400 || linhas[1].Trim().Length == 0 ? null : linhas[1].Trim();
            }
            catch
            {
                return null;
            }
        }
    }
}
'@

# Lê a sugestão pendente só para saber se existe (o preditor em C# é quem a mostra).
function global:__CodifyPendente {
  try {
    $arquivo = Join-Path $global:CodifyEstado 'proxima'
    if (-not (Test-Path -LiteralPath $arquivo)) { return $false }
    $linhas = @(Get-Content -LiteralPath $arquivo -TotalCount 2)
    $idade = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - [long]$linhas[0]
    return ($linhas.Count -ge 2 -and $idade -ge 0 -and $idade -le 86400)
  } catch { return $false }
}

# Compilar o C# custa algumas centenas de ms: espera o primeiro prompt aparecer (o terminal abre sem atraso).
# No mesmo gancho: com sugestão pendente, o PSReadLine mostra só o preditor (o histórico vence na ordem
# e mostraria `codify setup`, o último comando que o dev rodou); sem pendência, volta ao que era.
if ($global:CodifyOrbitaOcioso) { Unregister-Event -SubscriptionId $global:CodifyOrbitaOcioso.Id -ErrorAction SilentlyContinue }
$global:CodifyOrbitaPreditorOk = $false
$global:CodifyOrbitaFonte = $null
$global:CodifyOrbitaOcioso = Register-EngineEvent -SourceIdentifier PowerShell.OnIdle -Action {
  try {
    if (-not $global:CodifyOrbitaPreditorOk) {
      if (-not ('CodifyOrbita.Preditor' -as [type])) { Add-Type -TypeDefinition $global:CodifyPreditor -ErrorAction Stop }
      $tipo = [System.Management.Automation.Subsystem.SubsystemKind]::CommandPredictor
      try { [System.Management.Automation.Subsystem.SubsystemManager]::UnregisterSubsystem($tipo, [guid]'7f3c1a52-9b6e-4d38-8a41-2c5e0d9b6a17') } catch {}
      [System.Management.Automation.Subsystem.SubsystemManager]::RegisterSubsystem($tipo, [CodifyOrbita.Preditor]::new((Join-Path $global:CodifyEstado 'proxima')))
      $global:CodifyOrbitaPreditorOk = $true
      if ((Get-PSReadLineOption).PredictionSource -eq 'History') { Set-PSReadLineOption -PredictionSource HistoryAndPlugin }
    }

    $fonte = (Get-PSReadLineOption).PredictionSource
    if (__CodifyPendente) {
      if ($fonte -in 'History', 'HistoryAndPlugin') {
        $global:CodifyOrbitaFonte = $fonte
        Set-PSReadLineOption -PredictionSource Plugin
      }
    } elseif ($global:CodifyOrbitaFonte) {
      Set-PSReadLineOption -PredictionSource $global:CodifyOrbitaFonte
      $global:CodifyOrbitaFonte = $null
    }
  } catch {
    # Sem o preditor o Tab continua funcionando; só não aparece o texto cinza.
    Unregister-Event -SubscriptionId $global:CodifyOrbitaOcioso.Id -ErrorAction SilentlyContinue
  }
}

# ── Tab aceita o texto cinza em `codify` e `codify <comando>`; no resto, é o Tab de sempre ───────
$global:CodifyTabOriginal = (Get-PSReadLineKeyHandler -Bound | Where-Object { $_.Key -eq 'Tab' } | Select-Object -First 1).Function
if (-not $global:CodifyTabOriginal -or $global:CodifyTabOriginal -notmatch '^[A-Za-z]+$') { $global:CodifyTabOriginal = 'TabCompleteNext' }

Set-PSReadLineKeyHandler -Key Tab -BriefDescription 'CodifyTab' -ScriptBlock {
  param($tecla, $argumento)

  $linha = $null; $posicao = $null
  [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$linha, [ref]$posicao)

  if ($linha -match '^\s*codify(\s+\S*)?$' -and $posicao -eq $linha.Length) {
    [Microsoft.PowerShell.PSConsoleReadLine]::AcceptSuggestion($tecla, $argumento)
    $depois = $null
    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$depois, [ref]$posicao)
    if ($depois -ne $linha) { return }
  }

  $nome = $global:CodifyTabOriginal
  [Microsoft.PowerShell.PSConsoleReadLine]::$nome($tecla, $argumento)
}
