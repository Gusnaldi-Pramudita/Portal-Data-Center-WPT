<?php

use App\Http\Controllers\Billing\CustomerController;
use App\Http\Controllers\Billing\InvoiceController;
use App\Http\Controllers\Billing\PaymentController;
use App\Http\Controllers\Billing\ServicePlanController;
use App\Http\Controllers\Billing\SubscriptionController;
use App\Http\Middleware\AuthenticateBillingBridge;
use Illuminate\Support\Facades\Route;

Route::prefix('billing')->middleware([AuthenticateBillingBridge::class])->group(function (): void {
    Route::get('/summary', [InvoiceController::class, 'summary']);

    Route::get('/customers', [CustomerController::class, 'index']);
    Route::post('/customers', [CustomerController::class, 'store']);
    Route::get('/customers/{customer}', [CustomerController::class, 'show']);
    Route::patch('/customers/{customer}', [CustomerController::class, 'update']);

    Route::get('/service-plans', [ServicePlanController::class, 'index']);
    Route::post('/service-plans', [ServicePlanController::class, 'store']);
    Route::patch('/service-plans/{servicePlan}', [ServicePlanController::class, 'update']);

    Route::get('/subscriptions', [SubscriptionController::class, 'index']);
    Route::post('/subscriptions', [SubscriptionController::class, 'store']);
    Route::patch('/subscriptions/{subscription}', [SubscriptionController::class, 'update']);

    Route::get('/invoices', [InvoiceController::class, 'index']);
    Route::post('/invoices', [InvoiceController::class, 'store']);
    Route::get('/invoices/{invoice}', [InvoiceController::class, 'show']);
    Route::patch('/invoices/{invoice}/status', [InvoiceController::class, 'updateStatus']);
    Route::get('/invoices/{invoice}/pdf', [InvoiceController::class, 'downloadPdf']);
    Route::post('/invoices/{invoice}/send-email', [InvoiceController::class, 'sendEmail']);
    Route::post('/invoices/{invoice}/payments', [PaymentController::class, 'store']);
});
