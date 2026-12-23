<?php

namespace App\Http\Middleware;

use App\Models\RoleMapping;
use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class AuthenticateBillingBridge
{
    public function handle(Request $request, Closure $next): Response
    {
        if (Auth::check()) {
            return $next($request);
        }

        $sharedSecret = (string) config('billing.internal_shared_secret', '');
        $actorId = (string) $request->header('X-WPT-Actor-Id', '');
        $actorEmail = strtolower(trim((string) $request->header('X-WPT-Actor-Email', '')));
        $actorName = trim((string) $request->header('X-WPT-Actor-Name', ''));
        $actorRole = (string) $request->header('X-WPT-Actor-Role', '');
        $timestamp = (string) $request->header('X-WPT-Actor-Timestamp', '');
        $signature = (string) $request->header('X-WPT-Signature', '');

        if ($sharedSecret === '' || $actorId === '' || $actorEmail === '' || $actorRole === '' || $timestamp === '' || $signature === '') {
            return response()->json(['error' => 'Autentikasi billing diperlukan.'], 401);
        }

        if (! ctype_digit($timestamp) || abs(time() - (int) $timestamp) > 60) {
            return response()->json(['error' => 'Tanda tangan permintaan internal kedaluwarsa.'], 401);
        }

        if (! in_array($actorRole, [RoleMapping::ROLE_ADMIN, RoleMapping::ROLE_FINANCE], true)) {
            return response()->json(['error' => 'Peran internal tidak valid.'], 403);
        }

        $payload = "{$timestamp}|{$actorId}|{$actorEmail}|{$actorRole}";
        $expectedSignature = hash_hmac('sha256', $payload, $sharedSecret);
        if (! hash_equals($expectedSignature, $signature)) {
            return response()->json(['error' => 'Tanda tangan bridge internal tidak valid.'], 401);
        }

        $user = User::query()->firstOrCreate(
            ['email' => $actorEmail],
            [
                'name' => $actorName !== '' ? $actorName : 'Administrator WPT',
                'password' => Hash::make(Str::random(40)),
            ]
        );

        RoleMapping::query()->updateOrCreate(
            ['user_id' => $user->id],
            [
                'external_user_id' => $actorId,
                'role' => $actorRole,
                'customer_id' => null,
                'is_active' => true,
            ]
        );

        Auth::setUser($user->fresh('roleMapping'));

        return $next($request);
    }
}
