<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $table) {
            $table->id();
            $table->string('external_customer_id', 64)->nullable()->unique();
            $table->string('company_name', 180);
            $table->string('billing_name', 180);
            $table->string('billing_email', 255)->index();
            $table->string('tax_id_npwp', 64)->nullable();
            $table->text('address')->nullable();
            $table->string('status', 24)->default('active')->index();
            $table->timestamps();
        });

        Schema::create('customer_contacts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('customer_id')->constrained('customers')->restrictOnDelete();
            $table->string('name', 180);
            $table->string('email', 255);
            $table->string('phone', 64)->nullable();
            $table->string('role_label', 32)->default('primary');
            $table->boolean('is_primary')->default(false);
            $table->boolean('receive_invoices')->default(true);
            $table->timestamps();

            $table->unique(['customer_id', 'email']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_contacts');
        Schema::dropIfExists('customers');
    }
};
