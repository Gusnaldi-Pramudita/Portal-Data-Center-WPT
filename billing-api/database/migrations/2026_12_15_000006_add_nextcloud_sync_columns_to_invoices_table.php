<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->string('remote_disk', 32)->nullable()->after('pdf_sha256');
            $table->string('remote_path', 255)->nullable()->after('remote_disk');
            $table->string('remote_sync_status', 24)->default('disabled')->index()->after('remote_path');
            $table->unsignedSmallInteger('remote_sync_attempts')->default(0)->after('remote_sync_status');
            $table->timestamp('remote_synced_at')->nullable()->after('remote_sync_attempts');
            $table->string('remote_sync_error', 64)->nullable()->after('remote_synced_at');
        });
    }

    public function down(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropColumn([
                'remote_disk',
                'remote_path',
                'remote_sync_status',
                'remote_sync_attempts',
                'remote_synced_at',
                'remote_sync_error',
            ]);
        });
    }
};
