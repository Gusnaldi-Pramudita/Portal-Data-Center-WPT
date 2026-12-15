<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invoice_sequences', function (Blueprint $table) {
            $table->unsignedSmallInteger('year')->primary();
            $table->unsignedInteger('last_number')->default(0);
            $table->timestamps();
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->string('invoice_number', 32)->unique();
            $table->foreignId('customer_id')->constrained('customers')->restrictOnDelete();
            $table->char('currency', 3)->default('IDR');
            $table->unsignedBigInteger('subtotal_idr');
            $table->unsignedTinyInteger('tax_rate_percent')->default(0);
            $table->unsignedBigInteger('tax_idr')->default(0);
            $table->unsignedBigInteger('total_idr');
            $table->unsignedBigInteger('paid_idr')->default(0);
            $table->string('status', 24)->default('issued')->index(); // draft, issued, partially_paid, paid, overdue, void
            $table->timestamp('issued_at')->nullable();
            $table->date('due_date')->index();
            $table->timestamp('paid_at')->nullable();
            $table->string('pdf_disk', 32)->nullable();
            $table->string('pdf_path', 255)->nullable();
            $table->char('pdf_sha256', 64)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('invoice_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('invoice_id')->constrained('invoices')->restrictOnDelete();
            $table->foreignId('subscription_id')->nullable()->constrained('subscriptions')->restrictOnDelete();
            $table->string('description', 240);
            $table->unsignedInteger('quantity')->default(1);
            $table->unsignedBigInteger('unit_price_idr');
            $table->unsignedBigInteger('line_total_idr');
            $table->date('period_start')->nullable();
            $table->date('period_end')->nullable();
            $table->timestamps();
        });

        Schema::create('subscription_billing_periods', function (Blueprint $table) {
            $table->id();
            $table->foreignId('subscription_id')->constrained('subscriptions')->restrictOnDelete();
            $table->foreignId('invoice_id')->constrained('invoices')->restrictOnDelete();
            $table->date('period_start');
            $table->date('period_end');
            $table->timestamps();

            $table->unique(['subscription_id', 'period_start', 'period_end'], 'sub_period_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('subscription_billing_periods');
        Schema::dropIfExists('invoice_items');
        Schema::dropIfExists('invoices');
        Schema::dropIfExists('invoice_sequences');
    }
};
