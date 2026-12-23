<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('service_plans', function (Blueprint $table) {
            $table->string('category', 32)->default('colocation')->index()->after('code');
            $table->string('unit_label', 32)->default('unit')->after('billing_cycle');
        });

        Schema::table('invoices', function (Blueprint $table) {
            $table->unsignedBigInteger('discount_idr')->default(0)->after('subtotal_idr');
        });
    }

    public function down(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropColumn('discount_idr');
        });

        Schema::table('service_plans', function (Blueprint $table) {
            $table->dropColumn(['category', 'unit_label']);
        });
    }
};
