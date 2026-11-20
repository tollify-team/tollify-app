import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    """Creates the toll reports ("disputes") table. The reporting feature was
    merged into main without its migration, so this adds it."""

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('core', '0013_payments'),
    ]

    operations = [
        migrations.AlterField(
            model_name='notification',
            name='type',
            field=models.CharField(choices=[('new_toll', 'New toll detected'), ('payment_due', 'Payment due'), ('payment_overdue', 'Payment overdue'), ('payment_confirmed', 'Payment confirmed'), ('dispute_update', 'Toll report update')], max_length=30),
        ),
        migrations.CreateModel(
            name='TollDispute',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('reason', models.CharField(choices=[('wrong_amount', 'The amount is wrong'), ('not_my_vehicle', 'This was not my vehicle'), ('duplicate_charge', 'I was charged twice'), ('wrong_location', 'Wrong location or time'), ('already_paid', 'I already paid this'), ('other', 'Something else')], max_length=30)),
                ('description', models.TextField(blank=True, max_length=1000)),
                ('status', models.CharField(choices=[('open', 'Open'), ('resolved', 'Resolved'), ('rejected', 'Rejected')], default='open', max_length=10)),
                ('admin_response', models.TextField(blank=True, max_length=1000)),
                ('resolved_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('reporter', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='toll_disputes', to=settings.AUTH_USER_MODEL)),
                ('resolved_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='resolved_toll_disputes', to=settings.AUTH_USER_MODEL)),
                ('toll', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='disputes', to='core.tolltransaction')),
            ],
            options={
                'ordering': ['-created_at', '-id'],
                'constraints': [models.UniqueConstraint(condition=models.Q(('status', 'open')), fields=('toll',), name='one_open_dispute_per_toll')],
            },
        ),
    ]