#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Test FreeLLMAPI LAN endpoint compatibility
.DESCRIPTION
    Tests the FreeLLMAPI endpoints at http://192.168.166.70:31415/v1
    from a machine with LAN access to verify authentication-free and authenticated modes.
.NOTES
    Run this script on the user's Windows PC with LAN access to the FreeLLMAPI server.
#>

param(
    [string]$BaseUrl = 'http://192.168.166.70:31415/v1',
    [string]$ApiKey = ''
)

function Test-Endpoint {
    param(
        [string]$Method,
        [string]$Url,
        [string]$Body = $null,
        [hashtable]$Headers = @{}
    )

    try {
        $params = @{
            Method  = $Method
            Uri     = $Url
            TimeoutSec = 10
            Headers = $Headers
        }
        if ($Body) {
            $params.Body = $Body
            $params.ContentType = 'application/json'
        }

        $response = Invoke-RestMethod @params
        return @{
            Success = $true
            StatusCode = 200
            Body = $response
        }
    }
    catch {
        $statusCode = if ($_.Exception.Response) { $_.Exception.Response.StatusCode.value__ } else { 0 }
        return @{
            Success = $false
            StatusCode = $statusCode
            Error = $_.Exception.Message
        }
    }
}

Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "  FreeLLMAPI LAN Compatibility Test" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Target: $BaseUrl" -ForegroundColor Yellow
Write-Host "API Key: $(if ($ApiKey) { 'PROVIDED (' + $ApiKey.Length + ' chars)' } else { '(empty - testing auth-free mode)' })" -ForegroundColor Yellow
Write-Host ""

# Test 1: GET /models without API key
Write-Host "Test 1: GET $BaseUrl/models (no auth)" -ForegroundColor Green
$result = Test-Endpoint -Method 'GET' -Url "$BaseUrl/models"
if ($result.Success) {
    Write-Host "  SUCCESS (200)" -ForegroundColor Green
    Write-Host "  Models found: $($result.Body.data.Count)" -ForegroundColor Gray
    $result.Body.data | ForEach-Object { Write-Host "    - $($_.id)" -ForegroundColor Gray }
}
else {
    Write-Host "  FAILED ($($result.StatusCode)): $($result.Error)" -ForegroundColor Red
}
Write-Host ""

# Test 2: GET /models WITH API key (if provided)
if ($ApiKey) {
    Write-Host "Test 2: GET $BaseUrl/models (with API key)" -ForegroundColor Green
    $result = Test-Endpoint -Method 'GET' -Url "$BaseUrl/models" -Headers @{ 'Authorization' = "Bearer $ApiKey" }
    if ($result.Success) {
        Write-Host "  SUCCESS (200)" -ForegroundColor Green
        Write-Host "  Models found: $($result.Body.data.Count)" -ForegroundColor Gray
    }
    else {
        Write-Host "  FAILED ($($result.StatusCode)): $($result.Error)" -ForegroundColor Red
    }
    Write-Host ""
}

# Test 3: POST /chat/completions without API key
Write-Host "Test 3: POST $BaseUrl/chat/completions (no auth)" -ForegroundColor Green
$chatBody = @{
    model = if ($result.Success -and $result.Body.data.Count -gt 0) { $result.Body.data[0].id } else { 'test-model' }
    messages = @(
        @{ role = 'user'; content = 'Hello, respond with "OK" if you can hear me.' }
    )
    max_tokens = 50
    temperature = 0
} | ConvertTo-Json -Depth 5

$result = Test-Endpoint -Method 'POST' -Url "$BaseUrl/chat/completions" -Body $chatBody
if ($result.Success) {
    Write-Host "  SUCCESS (200)" -ForegroundColor Green
    Write-Host "  Response: $($result.Body.choices[0].message.content)" -ForegroundColor Gray
}
else {
    Write-Host "  FAILED ($($result.StatusCode)): $($result.Error)" -ForegroundColor Red
}
Write-Host ""

# Test 4: POST /chat/completions WITH API key (if provided)
if ($ApiKey) {
    Write-Host "Test 4: POST $BaseUrl/chat/completions (with API key)" -ForegroundColor Green
    $result = Test-Endpoint -Method 'POST' -Url "$BaseUrl/chat/completions" -Body $chatBody -Headers @{ 'Authorization' = "Bearer $ApiKey" }
    if ($result.Success) {
        Write-Host "  SUCCESS (200)" -ForegroundColor Green
        Write-Host "  Response: $($result.Body.choices[0].message.content)" -ForegroundColor Gray
    }
    else {
        Write-Host "  FAILED ($($result.StatusCode)): $($result.Error)" -ForegroundColor Red
    }
    Write-Host ""
}

Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "  Test Complete" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan