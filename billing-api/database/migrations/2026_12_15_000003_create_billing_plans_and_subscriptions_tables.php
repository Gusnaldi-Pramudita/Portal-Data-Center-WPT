<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('service_plans', function (Blueprint $table) {
            $table->id();
            $table->string('code', 64)->unique();
            $table->string('name', 180);
            $table->text('description')->nullable();
            $table->string('billing_cycle', 24)->default('monthly');
            $table->unsignedBigInteger('base_price_idr');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('subscriptions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignId('service_plan_id')->constrained('service_plans')->restrictOnDelete();
            $table->string('external_server_id', 64)->nullable()->index();
            $table->string('description', 240);
            $table->unsignedInteger('quantity')->default(1);
            $table->unsignedBigInteger('unit_price_idr');
            $table->unsignedTinyInteger('billing_day')->default(1);
            $table->date('next_billing_date')->index();
            $table->string('status', 24)->default('active')->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('subscriptions');
        Schema::dropIfExists('service_plans');
    }
};
