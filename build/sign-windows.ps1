param(
    [Parameter(Mandatory)]
    [string] $Path,
    [switch] $Sign
)

$ErrorActionPreference = 'Stop'

if ($Sign) {
    Import-Module ArtifactSigning -RequiredVersion $env:ARTIFACT_SIGNING_MODULE_VERSION

    # azure/login establishes the Azure CLI session using GitHub OIDC.
    $params = @{
        Endpoint                            = $env:AZURE_SIGNING_ENDPOINT
        CodeSigningAccountName              = $env:AZURE_SIGNING_ACCOUNT
        CertificateProfileName              = $env:AZURE_SIGNING_PROFILE
        Files                               = $Path
        FileDigest                          = 'SHA256'
        TimestampRfc3161                    = 'http://timestamp.acs.microsoft.com'
        TimestampDigest                     = 'SHA256'
        ExcludeEnvironmentCredential        = $true
        ExcludeWorkloadIdentityCredential   = $true
        ExcludeManagedIdentityCredential    = $true
        ExcludeSharedTokenCacheCredential   = $true
        ExcludeVisualStudioCredential       = $true
        ExcludeVisualStudioCodeCredential   = $true
        ExcludeAzureCliCredential           = $false
        ExcludeAzurePowerShellCredential    = $true
        ExcludeAzureDeveloperCliCredential  = $true
        ExcludeInteractiveBrowserCredential = $true
    }
    Invoke-ArtifactSigning @params
}

$signature = Get-AuthenticodeSignature -LiteralPath $Path
if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode') {
    throw "Expected a valid embedded Authenticode signature on $Path (status $($signature.Status), type $($signature.SignatureType))"
}
if (-not $signature.TimeStamperCertificate) {
    throw "Missing signing timestamp on $Path"
}
$publisher = $signature.SignerCertificate.GetNameInfo(
    [System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false
)
if ($publisher -cne $env:AZURE_SIGNING_PUBLISHER) {
    throw "Unexpected publisher '$publisher' on $Path (expected '$env:AZURE_SIGNING_PUBLISHER')"
}
Write-Host "Verified $Path signed by $publisher"
